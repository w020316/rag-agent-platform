package com.ragagent.agent;

import com.ragagent.observability.TraceService;
import com.ragagent.rag.HybridSearchService;
import com.ragagent.rag.RerankService;
import com.ragagent.security.TenantContext;
import com.ragagent.session.ConversationService;
import com.ragagent.session.Message;
import dev.langchain4j.model.chat.StreamingChatLanguageModel;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.chat.response.StreamingChatResponseHandler;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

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

    @Data
    public static class ChatReq {
        private Long kbId;
        private Long conversationId;
        @NotBlank(message = "问题不能为空")
        private String question;
    }

    @PostMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@Valid @RequestBody ChatReq req) {
        long startTime = System.currentTimeMillis();
        SseEmitter emitter = new SseEmitter(120_000L);
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        Long conversationId = req.getConversationId();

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

        List<HybridSearchService.RetrievedChunk> rawChunks = req.getKbId() != null
                ? hybridSearchService.search(req.getKbId(), tenantId, req.getQuestion(), 8)
                : List.of();
        List<RerankService.RerankResult> reranked = rawChunks.isEmpty()
                ? List.of()
                : rerankService.rerank(req.getQuestion(), rawChunks, 4);
        List<HybridSearchService.RetrievedChunk> chunks = reranked.stream()
                .map(r -> new HybridSearchService.RetrievedChunk(r.getChunkId(), r.getDocId(), r.getContent(), r.getRerankScore()))
                .toList();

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

        streamingChatModel.chat(prompt, new StreamingChatResponseHandler() {
            @Override
            public void onPartialResponse(String partialResponse) {
                fullResponse.append(partialResponse);
                try {
                    emitter.send(SseEmitter.event().name("token").data(Map.of("text", partialResponse)));
                } catch (IOException e) {
                    persistAssistant.run();
                    emitter.completeWithError(e);
                }
            }

            @Override
            public void onCompleteResponse(ChatResponse completeResponse) {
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
            }

            @Override
            public void onError(Throwable error) {
                persistAssistant.run();
                emitter.completeWithError(error);
            }
        });

        return emitter;
    }
}
