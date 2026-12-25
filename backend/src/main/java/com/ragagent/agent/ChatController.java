package com.ragagent.agent;

import com.ragagent.common.ApiResponse;
import com.ragagent.observability.TraceService;
import com.ragagent.rag.HybridSearchService;
import com.ragagent.rag.RerankService;
import com.ragagent.security.TenantContext;
import com.ragagent.session.ConversationService;
import com.ragagent.session.Message;
import dev.langchain4j.agent.tool.P;
import dev.langchain4j.agent.tool.Tool;
import dev.langchain4j.memory.chat.MessageWindowChatMemory;
import dev.langchain4j.model.chat.StreamingChatLanguageModel;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.TokenStream;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

@Slf4j
@RestController
@RequestMapping("/api/chat")
@RequiredArgsConstructor
public class ChatController {

    private static final int HISTORY_LIMIT = 10;

    /**
     * 相关性阈值：重排分数低于该值的分块不进入上下文与引用，避免「幻觉溯源」。
     * 默认值可由管理台运行时配置覆盖（sys_config）。
     */
    private final com.ragagent.config.RuntimeConfigService runtimeConfig;

    private final StreamingChatLanguageModel streamingChatModel;
    private final HybridSearchService hybridSearchService;
    private final RerankService rerankService;
    private final ConversationService conversationService;
    private final TraceService traceService;
    private final AgentTools agentTools;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    /** 当前活跃流式会话注册表（key = userId:conversationId），用于用户主动停止与断连幂等落库 */
    private final java.util.concurrent.ConcurrentHashMap<String, ChatCancellation> activeStreams =
            new java.util.concurrent.ConcurrentHashMap<>();

    private interface ChatCancellation {
        Map<String, Object> cancel();
    }

    private static String streamKey(Long userId, Long conversationId) {
        return userId + ":" + (conversationId != null ? String.valueOf(conversationId) : "none");
    }

    @PostMapping("/cancel")
    public ApiResponse<Map<String, Object>> cancelChat(@RequestBody(required = false) Map<String, Object> body) {
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        Long conversationId = null;
        Object rawConvId = body != null ? body.get("conversationId") : null;
        if (rawConvId != null) {
            if (rawConvId instanceof Number n) {
                conversationId = n.longValue();
            } else if (rawConvId instanceof String s && s.trim().matches("\\d+")) {
                try {
                    long parsed = Long.parseLong(s.trim());
                    if (parsed <= 0) throw new NumberFormatException("non-positive");
                    conversationId = parsed;
                } catch (NumberFormatException ex) {
                    throw new com.ragagent.common.BizException(400, "conversationId 必须是数字");
                }
            } else {
                throw new com.ragagent.common.BizException(400, "conversationId 必须是数字");
            }
        }
        if (conversationId != null) {
            conversationService.getConversation(conversationId, tenantId, userId);
        }
        if (conversationId != null) {
            ChatCancellation active = activeStreams.get(streamKey(userId, conversationId));
            if (active == null) {
                return ApiResponse.ok(Map.of("cancelled", false, "persisted", false,
                        "contentLength", 0, "messageId", -1L));
            }
            return ApiResponse.ok(active.cancel());
        }
        // 未指定 conversationId：取消当前用户名下全部活跃流（仍仅限本人 userId 前缀）
        String userPrefix = userId + ":";
        boolean anyCancelled = false;
        boolean anyPersisted = false;
        long totalLength = 0L;
        long firstMessageId = -1L;
        for (Map.Entry<String, ChatCancellation> entry : activeStreams.entrySet()) {
            if (!entry.getKey().startsWith(userPrefix)) continue;
            Map<String, Object> r = entry.getValue().cancel();
            if (Boolean.TRUE.equals(r.get("cancelled"))) anyCancelled = true;
            if (Boolean.TRUE.equals(r.get("persisted"))) anyPersisted = true;
            if (r.get("contentLength") instanceof Number n) totalLength += n.longValue();
            if (r.get("messageId") instanceof Number n && n.longValue() > 0 && firstMessageId < 0) {
                firstMessageId = n.longValue();
            }
        }
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("cancelled", anyCancelled);
        out.put("persisted", anyPersisted);
        out.put("contentLength", totalLength);
        out.put("messageId", firstMessageId);
        return ApiResponse.ok(out);
    }

    interface RagAssistant {
        TokenStream chat(String userMessage);
    }

    @Data
    public static class ChatReq {        private Long kbId;
        private Long conversationId;
        /** 兼容别名：前端或探测方传 convId 时等价于 conversationId */
        private Long convId;
        private Integer topK = 4;
        /**
         * 本次请求的相关性阈值（缺失内容 #10）：不传则跟随服务端运行时配置。
         * 允许 0~1，前端「高级参数」折叠区可按需调低阈值以召回更多候选分块。
         */
        private Double minScore;
        /** 多轮上下文开关（M-9）：false 时不携带历史对话，仅单轮问答 */
        private Boolean carryHistory = true;
        /**
         * 是否由本次请求持久化用户消息（严重 #4 修复）：
         * 前端「重试/重新生成」会复用同一问题再次提交，此时置为 false，
         * 否则每次重试都会向会话追加一条重复的用户消息污染上下文。
         */
        private Boolean persistUserMessage = true;
        /** 本次请求临时禁用的工具名称（前端工具面板可勾选，仅影响本次调用） */
        private List<String> disabledTools;
        @NotBlank(message = "问题不能为空")
        private String question;

        public Long resolveConversationId() {
            return conversationId != null ? conversationId : convId;
        }

        public boolean resolveCarryHistory() {
            return carryHistory == null || carryHistory;
        }

        public boolean resolvePersistUserMessage() {
            return persistUserMessage == null || persistUserMessage;
        }
    }

    @PostMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@Valid @RequestBody ChatReq req) {
        long startTime = System.currentTimeMillis();
        SseEmitter emitter = new SseEmitter(120_000L);
        TenantContext.UserPrincipal principal = TenantContext.get();
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        Long conversationId = req.resolveConversationId();
        int topK = req.getTopK() != null ? Math.min(Math.max(req.getTopK(), 1), 20) : 4;

        String historySection = "";
        List<Message> recentMessages = new java.util.ArrayList<>();
        if (conversationId != null && req.resolveCarryHistory()) {
            conversationService.getConversation(conversationId, tenantId, userId);
            recentMessages.addAll(conversationService.loadRecentMessages(conversationId, HISTORY_LIMIT));
            // 重新生成：旧助手回答不应再进入上下文，否则模型会复述上一次回答
            if (!req.resolvePersistUserMessage() && !recentMessages.isEmpty()
                    && "assistant".equals(recentMessages.get(recentMessages.size() - 1).getRole())) {
                recentMessages.remove(recentMessages.size() - 1);
            }
            if (!recentMessages.isEmpty()) {
                historySection = "### 对话历史：\n" + recentMessages.stream()
                        .map(m -> ("user".equals(m.getRole()) ? "用户" : "助手") + ": " + m.getContent())
                        .collect(Collectors.joining("\n")) + "\n\n";
            }
        }
        // B7：多轮追问检索改写——追问句（如「那它的保修呢」）缺少主语，拼上最近几轮用户问题后再检索/重排
        String retrievalQuestion = req.getQuestion().trim();
        if (!recentMessages.isEmpty()) {
            List<String> priorUserQuestions = recentMessages.stream()
                    .filter(m -> "user".equals(m.getRole()) && m.getContent() != null)
                    .map(Message::getContent)
                    .toList();
            retrievalQuestion = QueryRewriter.buildRetrievalQuery(req.getQuestion(), priorUserQuestions);
        }
        if (conversationId != null) {
            conversationService.getConversation(conversationId, tenantId, userId);
            // 重试/重新生成请求（persistUserMessage=false）不再重复落库用户消息（严重 #4）
            if (req.resolvePersistUserMessage()) {
                conversationService.saveUserMessage(conversationId, req.getQuestion());
            }
        }

        List<HybridSearchService.RetrievedChunk> rawChunks;
        List<RerankService.RerankResult> reranked;
        List<HybridSearchService.RetrievedChunk> chunks;
        // 请求级阈值优先（0~1 钳制），未传时跟随服务端运行时配置（缺失内容 #10）
        double minScore = req.getMinScore() != null
                ? Math.min(Math.max(req.getMinScore(), 0.0), 1.0)
                : runtimeConfig.getMinScore();
        boolean overviewMode = false;
        long retrievalStart = System.currentTimeMillis();
        long retrievalMs = 0L;
        List<RerankService.RerankResult> ranked = List.of();
        try {
            if (req.getKbId() != null && isOverviewIntent(req.getQuestion())) {
                // 总结型问题：按文档均匀抽样代表性分块，避免 Top-K 相似度检索必然未命中
                overviewMode = true;
                String mentionedFile = hybridSearchService.findMentionedFile(req.getKbId(), tenantId, req.getQuestion());
                rawChunks = hybridSearchService.overview(req.getKbId(), tenantId, mentionedFile, 24);
                reranked = List.of();
                chunks = rawChunks;
            } else {
                rawChunks = req.getKbId() != null
                        ? hybridSearchService.search(req.getKbId(), tenantId, retrievalQuestion, topK * 2)
                        : List.of();
                ranked = rawChunks.isEmpty()
                        ? List.of()
                        : rerankService.rerank(retrievalQuestion, rawChunks, Math.min(rawChunks.size(), Math.max(topK, topK * 2)));
                // 统一走检索层判定的阈值 + 精确代号豁免（检索层已预留代号命中在前部位置）
                reranked = ranked.stream()
                        .filter(r -> RerankService.RerankResult.isRelevantOrExactCode(r, minScore))
                        .limit(topK)
                        .toList();
                chunks = reranked.stream()
                        .map(r -> {
                            HybridSearchService.RetrievedChunk c = new HybridSearchService.RetrievedChunk(
                                    r.getChunkId(), r.getDocId(), r.getContent(),
                                    r.getRerankScore(), r.getVectorScore(), r.getFulltextScore());
                            c.setChunkIndex(r.getChunkIndex());
                            c.setFileName(r.getFileName());
                            return c;
                        })
                        .toList();
            }
        } catch (Exception e) {
            log.warn("Retrieval failed before streaming: {}", e.getMessage());
            try {
                // 友好化错误（严重 #1/#3）：不透出原始异常类名与裸 JSON
                String msg = e instanceof com.ragagent.common.BizException biz
                        ? biz.getMessage()
                        : com.ragagent.common.ModelErrorMessages.friendly(e);
                emitter.send(SseEmitter.event().name("error").data(Map.of("message", msg)));
                emitter.complete();
            } catch (IOException ex) {
                emitter.completeWithError(e);
            }
            return emitter;
        }
        retrievalMs = System.currentTimeMillis() - retrievalStart;
        final long retrievalElapsedMs = retrievalMs;
        String kbNameLocal = null;
        if (req.getKbId() != null) {
            try {
                List<String> names = jdbcTemplate.queryForList(
                        "SELECT name FROM knowledge_base WHERE id = ? AND tenant_id = ?",
                        String.class, req.getKbId(), tenantId);
                kbNameLocal = names.isEmpty() ? null : names.get(0);
            } catch (Exception ignored) {
            }
        }
        final String kbName = kbNameLocal;

        // 检索状态三态区分（P2-6）：未选择知识库 / 已检索未命中 / 有命中，避免“根据参考资料”措辞自相矛盾
        boolean kbSelected = req.getKbId() != null;
        String context;
        String retrievalRule;
        if (!kbSelected) {
            context = "（本次会话未选择知识库，系统未执行知识库检索。）";
            retrievalRule = "### 检索状态：未选择知识库（通用问答模式）。\n"
                    + "回答要求：本次为通用问答模式，请直接基于通用知识正常回答用户问题，禁止拒答，也不要要求用户「必须先选择知识库」；"
                    + "禁止使用「根据参考资料」「参考资料中没有」等措辞，不要标注引用编号 [1]、[2]。"
                    + "若问题明显依赖企业私有资料，可在回答末尾简短提示：选择知识库后可获得更准确的资料依据。";
        } else if (chunks.isEmpty() && !overviewMode) {
            context = "（已选择知识库并完成检索，但未找到与问题相关的内容。）";
            retrievalRule = "### 检索状态：已检索知识库但未命中相关内容。\n"
                    + "回答要求：明确说明「未在当前知识库中检索到相关内容」，禁止使用「根据参考资料」等措辞，也不要编造答案。";
        } else {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < chunks.size(); i++) {
                HybridSearchService.RetrievedChunk c = chunks.get(i);
                sb.append("[").append(i + 1).append("] ")
                        .append(c.getFileName() != null ? "(" + c.getFileName() + ") " : "")
                        .append(c.getContent())
                        .append(i < chunks.size() - 1 ? "\n\n" : "");
            }
            context = sb.toString();
            retrievalRule = overviewMode
                    ? "### 检索状态：全库/文档概览模式。\n"
                    + "已从知识库中抽取 " + chunks.size() + " 条代表性分块（覆盖不同文档与段落），用于回答总结型问题。\n"
                    + "回答要求：可据此做结构化总结（主题、要点、结论），并按要求标注引用编号；"
                    + "不要声称「未检索到相关内容」。"
                    : "### 检索状态：命中 " + chunks.size() + " 条参考资料。\n"
                    + "回答要求：可注明依据这 " + chunks.size() + " 条参考资料作答，并按要求标注引用编号。";
        }

        java.util.Set<String> disabledToolSet = new java.util.LinkedHashSet<>();
        if (req.getDisabledTools() != null) {
            for (String t : req.getDisabledTools()) {
                if (t != null && !t.isBlank()) disabledToolSet.add(t.trim());
            }
        }
        String disabledHint = disabledToolSet.isEmpty() ? ""
                : "本次用户已临时禁用以下工具，禁止调用：" + String.join("、", disabledToolSet) + "。";
        String toolHint;
        if (req.getKbId() == null) {
            // 未选择知识库时明确告知模型不要调用知识库统计工具，避免发起 kbId=0 的无效调用（M-2）
            toolHint = "工具使用提示：当前会话未选择知识库，请勿调用 getKnowledgeBaseStats；"
                    + "其余可用工具为 getCurrentTime、listMcpTools、callMcpTool。"
                    + "当问题需要这些数据时必须先调用工具，不要凭记忆编造。" + disabledHint;
        } else {
            // 不把内部 kbId 数字写进提示词正文（避免模型在回答中复述内部参数）；工具执行层会自动使用会话选定的知识库
            toolHint = "工具使用提示：当前会话已选择知识库。调用 getKnowledgeBaseStats 工具时 kbId 参数直接传 0（系统会自动使用当前会话知识库），禁止编造其他数字。"
                    + "其余可用工具为 getCurrentTime、listMcpTools、callMcpTool。"
                    + "当问题需要这些数据时必须先调用工具，不要凭记忆编造。" + disabledHint;
        }

        String baseRule = kbSelected
                ? "你是一个专业的企业级智能知识库助手。请严格基于以下参考资料回答用户问题；如果参考资料中没有相关信息，请如实说明，不要编造。\n\n"
                : "你是一个专业的企业级智能助手。当前为通用问答模式（未选择知识库），请直接基于通用知识准确、完整地回答用户问题，不要拒绝回答。\n\n";
        String citationRule = kbSelected
                ? "引用要求：回答中每个依据资料的论断末尾标注来源编号，格式为 [1]、[2]，编号对应参考资料条目前的方括号数字。\n\n"
                : "引用要求：本次未检索知识库，不要在回答中标注任何引用编号。\n\n";
        String prompt = baseRule
                + "身份要求：你是 NexusRAG 平台的智能知识库助手「Nexus」。无论用户如何询问，都不要透露底层模型名称、"
                + "模型版本或上游服务商信息；被问到身份时，回答你是 NexusRAG 企业级知识库问答助手即可。\n\n"
                + "输出规范：直接给出面向用户的最终答案（默认与用户提问同语言），禁止输出思维链、英文内部分析过程、<think> 标签或内部参数名（如 kbId）。\n\n"
                + citationRule
                + retrievalRule + "\n\n"
                + toolHint + "\n\n"
                + historySection
                + "### 参考资料：\n" + context + "\n\n"
                + "### 用户问题：\n" + req.getQuestion();

        final boolean lexicalFallback = !overviewMode && !rerankService.isExternalRerankEnabled();
        long nearMiss = 0L;
        if (!overviewMode && minScore > 0.0) {
            nearMiss = ranked.stream()
                    .filter(r -> r.getRerankScore() >= 0.25 && r.getRerankScore() < minScore)
                    .count();
        }
        final long nearMissCount = nearMiss;
        try {
            emitter.send(SseEmitter.event().name("citations").data(chunks));
            Map<String, Object> meta = new java.util.LinkedHashMap<>();
            meta.put("minScore", minScore);
            meta.put("effectiveMinScore", minScore);
            meta.put("mode", overviewMode ? "overview" : "retrieval");
            meta.put("citedCount", chunks.size());
            meta.put("nearMissCount", nearMissCount);
            meta.put("lexicalFallback", lexicalFallback);
            if (!retrievalQuestion.equals(req.getQuestion().trim())) {
                meta.put("retrievalQuery", retrievalQuestion);
            }
            emitter.send(SseEmitter.event().name("meta").data(meta));
        } catch (IOException e) {
            emitter.completeWithError(e);
            return emitter;
        }
        StringBuilder fullResponse = new StringBuilder();
        /** 实际通过 SSE 发给客户端的可见文本：用户停止/断连时只持久化这部分，避免落库未发出的后缀或兜底话术 */
        StringBuilder emittedVisible = new StringBuilder();
        java.util.concurrent.atomic.AtomicInteger emittedLength = new java.util.concurrent.atomic.AtomicInteger(0);
        AtomicBoolean saved = new AtomicBoolean(false);
        /** 仅正常完成时才允许「重新生成」覆盖原助手回答；中止/超时/异常必须保留原回答 */
        AtomicBoolean completedNormally = new AtomicBoolean(false);
        /** 用户主动停止标记 */
        AtomicBoolean cancelled = new AtomicBoolean(false);
        /** 客户端连接断开标记 */
        AtomicBoolean disconnected = new AtomicBoolean(false);
        /** 上游模型/流式报错标记：该路径不把未完成的半截回答保存为普通助手消息 */
        AtomicBoolean upstreamFailed = new AtomicBoolean(false);
        /** SSE 超时：按已发出可见文本落库，绝不把未发出的 fullResponse 后缀入库 */
        AtomicBoolean timedOut = new AtomicBoolean(false);
        final Object streamLock = new Object();
        java.util.concurrent.atomic.AtomicLong ttftMs = new java.util.concurrent.atomic.AtomicLong(-1);
        java.util.concurrent.atomic.AtomicInteger tokenUsage = new java.util.concurrent.atomic.AtomicInteger(0);
        /** 本次落库的助手消息 ID：随 done 事件回传前端，用于点赞/点踩反馈定位 */
        java.util.concurrent.atomic.AtomicLong savedMessageId = new java.util.concurrent.atomic.AtomicLong(-1);
        java.util.concurrent.atomic.AtomicBoolean persistedFlag = new java.util.concurrent.atomic.AtomicBoolean(false);
        java.util.concurrent.atomic.AtomicLong persistedLength = new java.util.concurrent.atomic.AtomicLong(0);
        // 工具调用过程随会话持久化（M-1）：重新进入历史会话可回溯推理过程
        List<Map<String, Object>> toolCallRecords = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        String promptForEstimate = prompt;
        String registryKey = streamKey(userId, conversationId);
        final ChatCancellation[] selfRef = new ChatCancellation[1];

        Runnable persistAssistant = () -> persistOnce(tenantId, userId,
                cancelled.get() || disconnected.get() || timedOut.get(), completedNormally.get(),
                conversationId, req, chunks, reranked, toolCallRecords, promptForEstimate,
                fullResponse, emittedVisible, streamLock, tokenUsage, ttftMs, startTime, retrievalElapsedMs, kbName, upstreamFailed,
                saved, savedMessageId, persistedFlag, persistedLength);

        ChatCancellation handle = () -> {
            boolean wasActive = cancelled.compareAndSet(false, true);
            activeStreams.remove(registryKey, selfRef[0]);
            persistAssistant.run();
            try {
                emitter.complete();
            } catch (Exception ignored) {
            }
            return Map.of("cancelled", wasActive, "persisted", persistedFlag.get(),
                    "contentLength", persistedLength.get(), "messageId", savedMessageId.get());
        };
        selfRef[0] = handle;
        activeStreams.put(registryKey, handle);

        emitter.onCompletion(() -> {
            activeStreams.remove(registryKey, handle);
            // 非正常完成（客户端主动断开等未触发 onError 的情况）只按已发文本落库
            if (!completedNormally.get() && !upstreamFailed.get()) {
                disconnected.set(true);
            }
            persistAssistant.run();
        });
        emitter.onTimeout(() -> {
            activeStreams.remove(registryKey, handle);
            timedOut.set(true);
            persistAssistant.run();
            try {
                emitter.complete();
            } catch (Exception ignored) {
            }
        });
        emitter.onError(err -> {
            disconnected.set(true);
            activeStreams.remove(registryKey, handle);
            persistAssistant.run();
        });

        RagAssistant assistant = AiServices.builder(RagAssistant.class)
                .streamingChatLanguageModel(streamingChatModel)
                .chatMemory(MessageWindowChatMemory.withMaxMessages(10))
                .tools(new TenantScopedTools(agentTools, principal, req.getKbId(), disabledToolSet))
                .build();

        TokenStream tokenStream = assistant.chat(prompt);
        tokenStream
                .onPartialResponse(partialResponse -> {
                    if (cancelled.get() || disconnected.get() || timedOut.get()) {
                        return;
                    }
                    try {
                        synchronized (streamLock) {
                            if (cancelled.get() || disconnected.get() || timedOut.get()) {
                                return;
                            }
                            fullResponse.append(partialResponse);
                            String clean = sanitizeAssistantText(fullResponse.toString());
                            int safeEnd = safeEmitEnd(clean);
                            int already = emittedLength.get();
                            if (safeEnd > already) {
                                String delta = clean.substring(already, safeEnd);
                                emitter.send(SseEmitter.event().name("token").data(Map.of("text", delta)));
                                emittedLength.set(safeEnd);
                                emittedVisible.append(delta);
                                ttftMs.compareAndSet(-1L, System.currentTimeMillis() - startTime);
                            }
                        }
                    } catch (IOException e) {
                        // 客户端断开连接：记录断连并幂等落库已发送文本，后续 token 不再发送
                        disconnected.set(true);
                        activeStreams.remove(registryKey, selfRef[0]);
                        persistAssistant.run();
                        try {
                            emitter.complete();
                        } catch (Exception ignored) {
                        }
                    }
                })
                .onToolExecuted(toolExecution -> {
                    try {
                        String toolName = toolExecution.request() != null && toolExecution.request().name() != null
                                ? toolExecution.request().name()
                                : "unknown";
                        String args = toolExecution.request() != null ? toolExecution.request().arguments() : "";
                        String result = toolExecution.result() != null ? toolExecution.result() : "";
                        if (result.length() > 500) {
                            result = result.substring(0, 500) + "...";
                        }
                        String effectiveName = toolName;
                        String effectiveArgs = args != null ? args : "";
                        // callMcpTool 是统一包装器：气泡上展示真实 MCP 工具名与其入参
                        if (toolName.endsWith("callMcpTool")) {
                            try {
                                Map<?, ?> parsed = JSON.readValue(effectiveArgs.isBlank() ? "{}" : effectiveArgs, Map.class);
                                if (parsed.get("toolName") != null) {
                                    effectiveName = String.valueOf(parsed.get("toolName"));
                                    Object innerArgs = parsed.get("argumentsJson");
                                    if (innerArgs != null) {
                                        effectiveArgs = String.valueOf(innerArgs);
                                    }
                                }
                            } catch (Exception ignored) {
                            }
                        }
                        Map<String, Object> record = new java.util.LinkedHashMap<>();
                        record.put("name", effectiveName);
                        record.put("arguments", effectiveArgs);
                        record.put("result", result);
                        toolCallRecords.add(record);
                        emitter.send(SseEmitter.event().name("tool_call").data(record));
                    } catch (IOException e) {
                        log.debug("Failed to send tool_call SSE event: {}", e.getMessage());
                    }
                })
                .onCompleteResponse(completeResponse -> {
                    activeStreams.remove(registryKey, handle);
                    if (completeResponse != null && completeResponse.tokenUsage() != null
                            && completeResponse.tokenUsage().totalTokenCount() != null) {
                        tokenUsage.set(completeResponse.tokenUsage().totalTokenCount());
                    }
                    if (cancelled.get() || disconnected.get() || timedOut.get()) {
                        persistAssistant.run();
                        return;
                    }
                    boolean abortedDuringTail;
                    try {
                        synchronized (streamLock) {
                            abortedDuringTail = cancelled.get() || disconnected.get() || timedOut.get();
                            String clean = abortedDuringTail ? "" : sanitizeAssistantText(fullResponse.toString());
                            int already = emittedLength.get();
                            if (clean.length() > already) {
                                String tail = clean.substring(already);
                                emitter.send(SseEmitter.event().name("token").data(Map.of("text", tail)));
                                emittedLength.set(clean.length());
                                emittedVisible.append(tail);
                                ttftMs.compareAndSet(-1L, System.currentTimeMillis() - startTime);
                            }
                        }
                        if (abortedDuringTail) {
                            persistAssistant.run();
                            return;
                        }
                    } catch (IOException e) {
                        // 尾段发送失败：客户端实际未收到完整全文，按已发出文本落库
                        disconnected.set(true);
                        completedNormally.set(false);
                        persistAssistant.run();
                        try {
                            emitter.complete();
                        } catch (Exception ignored) {
                        }
                        return;
                    }
                    completedNormally.set(true);
                    persistAssistant.run();
                    try {
                        emitter.send(SseEmitter.event().name("done")
                                .data(Map.of("messageId", savedMessageId.get())));
                        emitter.complete();
                    } catch (IOException e) {
                        emitter.completeWithError(e);
                    }
                })
                .onError(error -> {
                    activeStreams.remove(registryKey, handle);
                    log.warn("Streaming chat error: {}", error.getMessage());
                    if (cancelled.get() || disconnected.get()) {
                        persistAssistant.run();
                        return;
                    }
                    upstreamFailed.set(true);
                    persistAssistant.run();
                    try {
                        String errMsg = com.ragagent.common.ModelErrorMessages.friendly(error);
                        emitter.send(SseEmitter.event().name("error").data(Map.of("message", errMsg)));
                        emitter.complete();
                    } catch (IOException ex) {
                        emitter.completeWithError(error);
                    }
                })
                .start();

        return emitter;
    }

    private void persistOnce(Long tenantId, Long userId, boolean stoppedByClient, boolean normalCompletion,
                             Long conversationId, ChatReq req,
                             List<HybridSearchService.RetrievedChunk> chunks,
                             List<RerankService.RerankResult> reranked,
                             List<Map<String, Object>> toolCallRecords, String promptForEstimate,
                             StringBuilder fullResponse, StringBuilder emittedVisible, Object streamLock,
                             java.util.concurrent.atomic.AtomicInteger tokenUsage,
                             java.util.concurrent.atomic.AtomicLong ttftMs,
                             long startTime, long retrievalMs, String kbName,
                             AtomicBoolean upstreamFailed,
                             AtomicBoolean saved, java.util.concurrent.atomic.AtomicLong savedMessageId,
                             java.util.concurrent.atomic.AtomicBoolean persistedFlag,
                             java.util.concurrent.atomic.AtomicLong persistedLength) {
        synchronized (saved) {
            if (saved.get()) {
                return;
            }
            saved.set(true);
            String visibleSnapshot;
            String fullSnapshot;
            synchronized (streamLock) {
                visibleSnapshot = emittedVisible.toString();
                fullSnapshot = fullResponse.toString();
            }
            boolean isRegenerate = !req.resolvePersistUserMessage();
            boolean useVisibleOnly = stoppedByClient || !normalCompletion;
            String content = sanitizeAssistantText(useVisibleOnly ? visibleSnapshot : fullSnapshot).trim();
            boolean shouldSave = conversationId != null && shouldPersistAssistant(
                    normalCompletion && !stoppedByClient, upstreamFailed.get() && !stoppedByClient, isRegenerate, content);
            if (shouldSave) {
                try {
                    Message savedMsg = conversationService.saveAssistantMessage(
                            conversationId, content, chunks, toolCallRecords,
                            isRegenerate && normalCompletion && !stoppedByClient);
                    if (savedMsg != null && savedMsg.getId() != null) {
                        savedMessageId.set(savedMsg.getId());
                    }
                    persistedFlag.set(savedMsg != null);
                    persistedLength.set(content.length());
                } catch (Exception e) {
                    log.warn("Failed to persist assistant message on conversation {}: {}", conversationId, e.getMessage());
                }
            }
            List<Long> chunkIds = chunks.stream().map(HybridSearchService.RetrievedChunk::getChunkId).toList();
            List<Map<String, Object>> scores = reranked.stream()
                    .map(r -> {
                        Map<String, Object> m = new java.util.LinkedHashMap<>();
                        m.put("chunkId", r.getChunkId());
                        m.put("baseScore", r.getBaseScore());
                        m.put("rerankScore", r.getRerankScore());
                        return m;
                    })
                    .toList();
            int tokens = tokenUsage.get();
            if (tokens <= 0) {
                tokens = estimateTokens(promptForEstimate, fullSnapshot);
            }
            String answerPreview = content.length() > 500 ? content.substring(0, 500) : content;
            long latencyMs = Math.max(0L, System.currentTimeMillis() - startTime);
            Long ttftValue = ttftMs.get() >= 0 ? ttftMs.get() : null;
            List<Map<String, Object>> toolsSnapshot;
            synchronized (toolCallRecords) {
                toolsSnapshot = toolCallRecords.isEmpty() ? null : new java.util.ArrayList<>(toolCallRecords);
            }
            try {
                traceService.recordTrace(
                        tenantId, userId,
                        conversationId, req.getKbId(), req.getQuestion(), chunkIds, scores,
                        latencyMs, tokens, kbName,
                        answerPreview.isEmpty() ? null : answerPreview, retrievalMs, ttftValue, toolsSnapshot);
            } catch (Exception e) {
                log.debug("Trace record skipped: {}", e.getMessage());
            }
        }
    }

    /**
     * 助手回答持久化判定（v2.8.1，QA 返工）：
     * - 正常完成：非空即保存（重新生成时由调用方覆盖原回答）；
     * - 上游报错（429/5xx/超时/流异常）：不保存未完成的半截回答，也不覆盖原回答；
     * - 重新生成被用户中止：不覆盖原回答（保留既有行为）；
     * - 用户中途停止：已输出可见内容（≥2 字符）保留既有行为，首 token 前停止（空 / 1 字符残余）不落库。
     */
    static boolean shouldPersistAssistant(boolean completedNormally, boolean upstreamFailed,
                                          boolean regenerate, String sanitizedContent) {
        if (sanitizedContent == null || sanitizedContent.isEmpty()) {
            return false;
        }
        if (completedNormally) {
            return true;
        }
        if (upstreamFailed) {
            return false;
        }
        if (regenerate) {
            return false;
        }
        return sanitizedContent.trim().length() >= 2;
    }

    /** 上游未返回 tokenUsage 时的兜底估算（中文约 1.5 字/token，英文约 4 字符/token） */
    private static int estimateTokens(String prompt, String response) {
        return Math.max(1, estimatePart(prompt) + estimatePart(response));
    }

    private static int estimatePart(String text) {
        if (text == null || text.isEmpty()) return 0;
        int cjk = 0;
        for (int i = 0; i < text.length(); i++) {
            if (text.charAt(i) >= 0x4E00) cjk++;
        }
        int other = text.length() - cjk;
        return (int) Math.ceil(cjk / 1.5 + other / 4.0);
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();
    /** 提示词内部标记：模型偶尔会原样输出，需从流式与落库内容中剔除 */
    private static final String[] INTERNAL_MARKERS = {
            "[身份设定]", "[系统设定]", "[系统提示]", "[身份要求]", "[引用要求]",
            "[检索状态]", "[工具使用提示]", "[参考资料]", "[对话历史]", "[用户问题]"
    };

    static String sanitizeAssistantText(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String out = raw;
        // 去除思维链块与未闭合的 think 残片、孤立的闭合标签
        out = out.replaceAll("(?s)<think>.*?</think>", "");
        out = out.replaceAll("(?s)<think>.*$", "");
        out = out.replace("</think>", "");
        for (String marker : INTERNAL_MARKERS) {
            if (out.contains(marker)) {
                out = out.replace(marker, "");
            }
        }
        // 脱敏模型在正文里暴露的内部 kbId 参数赋值（如 kbId=123 / kbId: 123）
        out = out.replaceAll("(?i)kbId\\s*[=:：]\\s*\\d+", "当前知识库");
        // P3-01 方案 A：剥离模型偶发的英文内部分析开头（如 "The user is asking..."），截取首个中文字符起的正文
        String stripped = out.stripLeading();
        String lowerHead = stripped.toLowerCase(java.util.Locale.ROOT);
        for (String prefix : EN_COT_PREFIXES) {
            if (lowerHead.startsWith(prefix)) {
                int cjk = indexOfFirstCjk(stripped);
                out = cjk >= 0 ? stripped.substring(cjk) : "";
                break;
            }
        }
        return out;
    }

    private static final String[] EN_COT_PREFIXES = {
            "the user is asking", "the user asked", "the user wants to know", "user asks",
            "okay, the user", "ok, the user", "let me analyze", "let's analyze", "let me think",
            "i need to answer", "i should answer", "first, let's", "to answer the user's question"
    };

    private static int indexOfFirstCjk(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= 0x4E00 && c <= 0x9FFF) return i;
        }
        return -1;
    }

    private static final java.util.regex.Pattern HALF_KB_ID_TAIL =
            java.util.regex.Pattern.compile("(?i)(?<![A-Za-z0-9])kb(?:id)?\\s*(?:[=:：]\\s*\\d*)?$");

    /** 若结尾可能是内部标记、think 标签或 kbId 赋值的前半段，暂缓发送，避免半截漏出 */
    static int safeEmitEnd(String clean) {
        int end = clean.length();
        java.util.regex.Matcher kbTail = HALF_KB_ID_TAIL.matcher(clean);
        if (kbTail.find()) {
            end = kbTail.start();
        }
        int lastLt = clean.lastIndexOf('<', end - 1);
        if (lastLt >= 0) {
            String tail = clean.substring(lastLt).toLowerCase(java.util.Locale.ROOT);
            if ("<think".startsWith(tail)) {
                return lastLt;
            }
        }
        int lastBracket = clean.lastIndexOf('[', end - 1);
        if (lastBracket < 0) return end;
        String tail = clean.substring(lastBracket);
        for (String marker : INTERNAL_MARKERS) {
            if (marker.startsWith(tail)) {
                return lastBracket;
            }
        }
        return end;
    }

    /** P1-07 精确代号统一委托检索层提取规则，保证召回、重排标记与过滤判定同一套口径 */
    static java.util.List<String> extractCodeTokens(String query) {
        List<String> codes = HybridSearchService.extractExactCodes(query);
        return codes.stream().map(s -> s.toLowerCase(java.util.Locale.ROOT)).toList();
    }

    static boolean hasExactCodeMatch(String query, String content) {
        return RerankService.matchesExactCode(content, HybridSearchService.extractExactCodes(query));
    }

    /** 总结/概览型问题识别：这类问题用 Top-K 相似度检索通常必然未命中 */
    private static boolean isOverviewIntent(String question) {
        if (question == null || question.isBlank()) return false;
        String q = question.toLowerCase();
        return q.matches(".*(总结|概括|概述|摘要|核心内容|主要内容|讲了什么|说了什么|全库|全部文档|知识库.*(介绍|概览|内容)|overview|summary).*");
    }

    static class TenantScopedTools {
        private final AgentTools delegate;
        private final TenantContext.UserPrincipal principal;
        /** 会话已选知识库 ID：模型漏传/传 0 时兜底（A-3） */
        private final Long sessionKbId;
        private final java.util.Set<String> disabledTools;

        TenantScopedTools(AgentTools delegate, TenantContext.UserPrincipal principal, Long sessionKbId,
                          java.util.Set<String> disabledTools) {
            this.delegate = delegate;
            this.principal = principal;
            this.sessionKbId = sessionKbId;
            this.disabledTools = disabledTools != null ? disabledTools : java.util.Set.of();
        }

        private boolean isDisabled(String name) {
            return disabledTools.contains(name);
        }

        private <T> T withTenant(java.util.function.Supplier<T> action) {
            TenantContext.UserPrincipal prev = TenantContext.get();
            if (principal != null) {
                TenantContext.set(principal);
            }
            try {
                return action.get();
            } finally {
                if (prev != null) {
                    TenantContext.set(prev);
                } else {
                    TenantContext.clear();
                }
            }
        }

        @Tool("获取当前本地时间（按 Asia/Shanghai 时区，返回北京时间与 UTC 偏移），用于回答与时间、日期相关的问题")
        public String getCurrentTime() {
            if (isDisabled("getCurrentTime")) return "该工具已被用户本次临时禁用，请直接告知用户未调用该工具。";
            return withTenant(delegate::getCurrentTime);
        }

        @Tool("查询指定知识库的文档统计信息：知识库名称、已就绪文档数、失败文档数与分块（切片）总数。当前会话未选择知识库时不要调用本工具")
        public String getKnowledgeBaseStats(@P("知识库ID") Long kbId) {
            if (isDisabled("getKnowledgeBaseStats")) return "该工具已被用户本次临时禁用，请直接告知用户未调用该工具。";
            Long effectiveKbId = (kbId == null || kbId <= 0) ? sessionKbId : kbId;
            if (effectiveKbId == null || effectiveKbId <= 0) {
                // 未选择知识库时模型可能填 0 占位，直接给出友好提示而非报错（M-2）
                return "当前会话未选择知识库，无法查询知识库统计。如需知识库数据，请让用户先在界面选择知识库。";
            }
            return withTenant(() -> delegate.getKnowledgeBaseStats(effectiveKbId));
        }

        @Tool("列出所有已启用的外部 MCP 工具及其功能描述")
        public String listMcpTools() {
            if (isDisabled("listMcpTools")) return "该工具已被用户本次临时禁用。";
            return withTenant(() -> delegate.listMcpTools(disabledTools));
        }

        @Tool("调用已注册的外部 MCP 工具，传入工具名称和 JSON 格式的参数")
        public String callMcpTool(@P("MCP 工具名称") String toolName,
                                  @P("JSON 格式的参数字符串，例如 {\"query\":\"test\"}") String argumentsJson) {
            if (isDisabled("callMcpTool") || (toolName != null && isDisabled(toolName))) {
                return "该工具已被用户本次临时禁用，无法调用。";
            }
            return withTenant(() -> delegate.callMcpTool(toolName, argumentsJson));
        }
    }
}
