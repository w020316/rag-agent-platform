package com.ragagent.agent;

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
                List<RerankService.RerankResult> ranked = rawChunks.isEmpty()
                        ? List.of()
                        : rerankService.rerank(retrievalQuestion, rawChunks, topK);
                // 相关性阈值过滤（v2.8.0）：融合分达到阈值 + 绝对相关守卫（词法重叠为 0 时要求向量相似度足够高），
                // 未命中的提问不再塞入无关引用，citations 为空时走「未命中」分支
                reranked = ranked.stream()
                        .filter(r -> RerankService.RerankResult.isRelevant(r, minScore))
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
            // A-3：把已选知识库 ID 明确写入提示词，杜绝模型编造 kbId=0
            toolHint = "工具使用提示：当前会话已选择知识库，kbId=" + req.getKbId()
                    + "。调用 getKnowledgeBaseStats 工具时，参数 kbId 必须传 " + req.getKbId() + "，禁止传 0 或其他值。"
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
                + citationRule
                + retrievalRule + "\n\n"
                + toolHint + "\n\n"
                + historySection
                + "### 参考资料：\n" + context + "\n\n"
                + "### 用户问题：\n" + req.getQuestion();

        try {
            emitter.send(SseEmitter.event().name("citations").data(chunks));
            Map<String, Object> meta = new java.util.LinkedHashMap<>();
            meta.put("minScore", minScore);
            meta.put("mode", overviewMode ? "overview" : "retrieval");
            meta.put("citedCount", chunks.size());
            if (!retrievalQuestion.equals(req.getQuestion().trim())) {
                meta.put("retrievalQuery", retrievalQuestion);
            }
            emitter.send(SseEmitter.event().name("meta").data(meta));
        } catch (IOException e) {
            emitter.completeWithError(e);
            return emitter;
        }

        StringBuilder fullResponse = new StringBuilder();
        java.util.concurrent.atomic.AtomicInteger emittedLength = new java.util.concurrent.atomic.AtomicInteger(0);
        AtomicBoolean saved = new AtomicBoolean(false);
        /** 仅正常完成时才允许「重新生成」覆盖原助手回答；中止/超时/异常必须保留原回答 */
        AtomicBoolean completedNormally = new AtomicBoolean(false);
        /** 上游模型/流式报错标记（v2.8.1）：该路径不把未完成的半截回答保存为普通助手消息 */
        AtomicBoolean upstreamFailed = new AtomicBoolean(false);
        java.util.concurrent.atomic.AtomicInteger tokenUsage = new java.util.concurrent.atomic.AtomicInteger(0);
        /** 本次落库的助手消息 ID：随 done 事件回传前端，用于点赞/点踩反馈定位 */
        java.util.concurrent.atomic.AtomicLong savedMessageId = new java.util.concurrent.atomic.AtomicLong(-1);
        // 工具调用过程随会话持久化（M-1）：重新进入历史会话可回溯推理过程
        List<Map<String, Object>> toolCallRecords = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        String promptForEstimate = prompt;
        Runnable persistAssistant = () -> {
            if (saved.compareAndSet(false, true)) {
                boolean isRegenerate = !req.resolvePersistUserMessage();
                if (conversationId != null) {
                    String content = sanitizeAssistantText(fullResponse.toString());
                    // v2.8.1（QA 返工）：明确区分持久化策略——
                    // 正常完成：保存（重新生成时可覆盖原回答）；上游报错（429/5xx/超时/异常）：不落库半截回答、不覆盖原回答；
                    // 重新生成被用户中止：不覆盖原回答；用户中途停止：已输出可见内容（≥2 字符）保留，首 token 前停止不落库空/1 字符残余
                    boolean shouldSave = shouldPersistAssistant(
                            completedNormally.get(), upstreamFailed.get(), isRegenerate, content);
                    if (shouldSave) {
                        Message savedMsg = conversationService.saveAssistantMessage(
                                conversationId, content, chunks, toolCallRecords,
                                isRegenerate && completedNormally.get());
                        if (savedMsg != null && savedMsg.getId() != null) {
                            savedMessageId.set(savedMsg.getId());
                        }
                    }
                }
                List<Long> chunkIds = chunks.stream().map(HybridSearchService.RetrievedChunk::getChunkId).toList();
                List<Map<String, Object>> scores = reranked.stream()
                        .map(r -> Map.<String, Object>of(
                                "chunkId", r.getChunkId(),
                                "baseScore", r.getBaseScore(),
                                "rerankScore", r.getRerankScore()
                        ))
                        .toList();
                int tokens = tokenUsage.get();
                if (tokens <= 0) {
                    tokens = estimateTokens(promptForEstimate, fullResponse.toString());
                }
                traceService.recordTrace(
                        tenantId,
                        userId,
                        conversationId,
                        req.getKbId(),
                        req.getQuestion(),
                        chunkIds,
                        scores,
                        System.currentTimeMillis() - startTime,
                        tokens
                );
            }
        };

        emitter.onCompletion(persistAssistant);
        emitter.onTimeout(persistAssistant);

        RagAssistant assistant = AiServices.builder(RagAssistant.class)
                .streamingChatLanguageModel(streamingChatModel)
                .chatMemory(MessageWindowChatMemory.withMaxMessages(10))
                .tools(new TenantScopedTools(agentTools, principal, req.getKbId(), disabledToolSet))
                .build();

        TokenStream tokenStream = assistant.chat(prompt);
        tokenStream
                .onPartialResponse(partialResponse -> {
                    fullResponse.append(partialResponse);
                    try {
                        String clean = sanitizeAssistantText(fullResponse.toString());
                        int safeEnd = safeEmitEnd(clean);
                        int already = emittedLength.get();
                        if (safeEnd > already) {
                            String delta = clean.substring(already, safeEnd);
                            emittedLength.set(safeEnd);
                            emitter.send(SseEmitter.event().name("token").data(Map.of("text", delta)));
                        }
                    } catch (IOException e) {
                        persistAssistant.run();
                        emitter.completeWithError(e);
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
                    if (completeResponse != null && completeResponse.tokenUsage() != null
                            && completeResponse.tokenUsage().totalTokenCount() != null) {
                        tokenUsage.set(completeResponse.tokenUsage().totalTokenCount());
                    }
                    completedNormally.set(true);
                    try {
                        String clean = sanitizeAssistantText(fullResponse.toString());
                        int already = emittedLength.get();
                        if (clean.length() > already) {
                            emittedLength.set(clean.length());
                            emitter.send(SseEmitter.event().name("token")
                                    .data(Map.of("text", clean.substring(already))));
                        }
                    } catch (IOException ignored) {
                    }
                    persistAssistant.run();
                    try {
                        // done 事件携带落库消息 ID（无会话或空回答时为 -1），前端用于反馈定位
                        emitter.send(SseEmitter.event().name("done")
                                .data(Map.of("messageId", savedMessageId.get())));
                        emitter.complete();
                    } catch (IOException e) {
                        emitter.completeWithError(e);
                    }
                })
                .onError(error -> {
                    log.warn("Streaming chat error: {}", error.getMessage());
                    // 上游报错（429/5xx/超时/流中断）：标记后由 persistAssistant 跳过半截回答落库（trace 仍记录）
                    upstreamFailed.set(true);
                    persistAssistant.run();
                    try {
                        // 严重 #3：限流等上游异常友好化，不暴露 Java 类名与裸 JSON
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

    private static String sanitizeAssistantText(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String out = raw;
        for (String marker : INTERNAL_MARKERS) {
            if (out.contains(marker)) {
                out = out.replace(marker, "");
            }
        }
        return out;
    }

    /** 若结尾可能是内部标记的前半段（如 "[身份"），暂缓发送，避免标记被拆成半截漏出 */
    private static int safeEmitEnd(String clean) {
        int end = clean.length();
        int lastBracket = clean.lastIndexOf('[');
        if (lastBracket < 0) return end;
        String tail = clean.substring(lastBracket);
        for (String marker : INTERNAL_MARKERS) {
            if (marker.startsWith(tail)) {
                return lastBracket;
            }
        }
        return end;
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
