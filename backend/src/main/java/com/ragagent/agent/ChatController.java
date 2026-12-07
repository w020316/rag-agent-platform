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
    public static class ChatReq {
        private Long kbId;
        private Long conversationId;
        /** 兼容别名：前端或探测方传 convId 时等价于 conversationId */
        private Long convId;
        private Integer topK = 4;
        @NotBlank(message = "问题不能为空")
        private String question;

        public Long resolveConversationId() {
            return conversationId != null ? conversationId : convId;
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
        int topK = req.getTopK() != null ? Math.min(Math.max(req.getTopK(), 1), 10) : 4;

        String historySection = "";
        if (conversationId != null) {
            conversationService.getConversation(conversationId, tenantId, userId);
            List<Message> recentMessages = conversationService.loadRecentMessages(conversationId, HISTORY_LIMIT);
            if (!recentMessages.isEmpty()) {
                historySection = "### 对话历史：\n" + recentMessages.stream()
                        .map(m -> ("user".equals(m.getRole()) ? "用户" : "助手") + ": " + m.getContent())
                        .collect(Collectors.joining("\n")) + "\n\n";
            }
            conversationService.saveUserMessage(conversationId, req.getQuestion());
        }

        List<HybridSearchService.RetrievedChunk> rawChunks;
        List<RerankService.RerankResult> reranked;
        List<HybridSearchService.RetrievedChunk> chunks;
        try {
            rawChunks = req.getKbId() != null
                    ? hybridSearchService.search(req.getKbId(), tenantId, req.getQuestion(), topK * 2)
                    : List.of();
            reranked = rawChunks.isEmpty()
                    ? List.of()
                    : rerankService.rerank(req.getQuestion(), rawChunks, topK);
            chunks = reranked.stream()
                    .map(r -> new HybridSearchService.RetrievedChunk(r.getChunkId(), r.getDocId(), r.getContent(),
                            r.getRerankScore(), r.getVectorScore(), r.getFulltextScore()))
                    .toList();
        } catch (Exception e) {
            log.warn("Retrieval failed before streaming: {}", e.getMessage());
            try {
                String msg = e.getMessage() != null ? e.getMessage() : "知识库检索服务暂不可用";
                emitter.send(SseEmitter.event().name("error").data(Map.of("message", msg)));
                emitter.complete();
            } catch (IOException ex) {
                emitter.completeWithError(e);
            }
            return emitter;
        }

        String context = chunks.isEmpty()
                ? "无知识库参考内容。"
                : chunks.stream()
                    .map(c -> "[文档#" + c.getDocId() + "] " + c.getContent())
                    .collect(Collectors.joining("\n\n"));

        String prompt = "你是一个专业的企业级智能知识库助手。请严格基于以下参考资料回答用户问题；如果参考资料中没有相关信息，请如实说明。\n\n"
                + historySection
                + "### 参考资料：\n" + context + "\n\n"
                + "### 用户问题：\n" + req.getQuestion();

        try {
            emitter.send(SseEmitter.event().name("citations").data(chunks));
        } catch (IOException e) {
            emitter.completeWithError(e);
            return emitter;
        }

        StringBuilder fullResponse = new StringBuilder();
        AtomicBoolean saved = new AtomicBoolean(false);
        java.util.concurrent.atomic.AtomicInteger tokenUsage = new java.util.concurrent.atomic.AtomicInteger(0);
        Runnable persistAssistant = () -> {
            if (saved.compareAndSet(false, true)) {
                if (conversationId != null) {
                    String content = fullResponse.toString();
                    if (!content.isEmpty()) {
                        conversationService.saveAssistantMessage(conversationId, content, chunks);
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
                traceService.recordTrace(
                        tenantId,
                        userId,
                        conversationId,
                        req.getKbId(),
                        req.getQuestion(),
                        chunkIds,
                        scores,
                        System.currentTimeMillis() - startTime,
                        tokenUsage.get()
                );
            }
        };

        emitter.onCompletion(persistAssistant);
        emitter.onTimeout(persistAssistant);

        RagAssistant assistant = AiServices.builder(RagAssistant.class)
                .streamingChatLanguageModel(streamingChatModel)
                .chatMemory(MessageWindowChatMemory.withMaxMessages(10))
                .tools(new TenantScopedTools(agentTools, principal))
                .build();

        TokenStream tokenStream = assistant.chat(prompt);
        tokenStream
                .onPartialResponse(partialResponse -> {
                    fullResponse.append(partialResponse);
                    try {
                        emitter.send(SseEmitter.event().name("token").data(Map.of("text", partialResponse)));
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
                        emitter.send(SseEmitter.event().name("tool_call").data(Map.of(
                                "name", toolName,
                                "arguments", args != null ? args : "",
                                "result", result
                        )));
                    } catch (IOException e) {
                        log.debug("Failed to send tool_call SSE event: {}", e.getMessage());
                    }
                })
                .onCompleteResponse(completeResponse -> {
                    if (completeResponse != null && completeResponse.tokenUsage() != null
                            && completeResponse.tokenUsage().totalTokenCount() != null) {
                        tokenUsage.set(completeResponse.tokenUsage().totalTokenCount());
                    }
                    persistAssistant.run();
                    try {
                        emitter.send(SseEmitter.event().name("done").data("[DONE]"));
                        emitter.complete();
                    } catch (IOException e) {
                        emitter.completeWithError(e);
                    }
                })
                .onError(error -> {
                    log.warn("Streaming chat error: {}", error.getMessage());
                    persistAssistant.run();
                    try {
                        String errMsg = error.getMessage() != null ? error.getMessage() : "模型服务暂时不可用";
                        emitter.send(SseEmitter.event().name("error").data(Map.of("message", errMsg)));
                        emitter.complete();
                    } catch (IOException ex) {
                        emitter.completeWithError(error);
                    }
                })
                .start();

        return emitter;
    }

    static class TenantScopedTools {
        private final AgentTools delegate;
        private final TenantContext.UserPrincipal principal;

        TenantScopedTools(AgentTools delegate, TenantContext.UserPrincipal principal) {
            this.delegate = delegate;
            this.principal = principal;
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

        @Tool("获取当前系统时间，用于回答与时间、日期相关的问题")
        public String getCurrentTime() {
            return withTenant(delegate::getCurrentTime);
        }

        @Tool("查询指定知识库的文档统计信息，包括名称和已就绪的文档数量")
        public String getKnowledgeBaseStats(@P("知识库ID") Long kbId) {
            return withTenant(() -> delegate.getKnowledgeBaseStats(kbId));
        }

        @Tool("列出所有已注册的外部 MCP 工具及其功能描述")
        public String listMcpTools() {
            return withTenant(delegate::listMcpTools);
        }

        @Tool("调用已注册的外部 MCP 工具，传入工具名称和 JSON 格式的参数")
        public String callMcpTool(@P("MCP 工具名称") String toolName,
                                  @P("JSON 格式的参数字符串，例如 {\"query\":\"test\"}") String argumentsJson) {
            return withTenant(() -> delegate.callMcpTool(toolName, argumentsJson));
        }
    }
}
