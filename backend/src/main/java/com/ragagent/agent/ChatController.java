package com.ragagent.agent;

import com.ragagent.rag.HybridSearchService;
import com.ragagent.security.TenantContext;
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
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/chat")
@RequiredArgsConstructor
public class ChatController {

    private final StreamingChatLanguageModel streamingChatModel;
    private final HybridSearchService hybridSearchService;

    @Data
    public static class ChatReq {
        private Long kbId;
        @NotBlank(message = "问题不能为空")
        private String question;
    }

    @PostMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@Valid @RequestBody ChatReq req) {
        SseEmitter emitter = new SseEmitter(120_000L);
        Long tenantId = TenantContext.getTenantId();

        List<HybridSearchService.RetrievedChunk> chunks = req.getKbId() != null
                ? hybridSearchService.search(req.getKbId(), tenantId, req.getQuestion(), 4)
                : List.of();

        String context = chunks.isEmpty()
                ? "无知识库参考内容。"
                : chunks.stream()
                    .map(c -> "[文档#" + c.getDocId() + "] " + c.getContent())
                    .collect(Collectors.joining("\n\n"));

        String prompt = "你是一个专业的企业级智能知识库助手。请严格基于以下参考资料回答用户问题；如果参考资料中没有相关信息，请如实说明。\n\n"
                + "### 参考资料：\n" + context + "\n\n"
                + "### 用户问题：\n" + req.getQuestion();

        try {
            emitter.send(SseEmitter.event().name("citations").data(chunks));
        } catch (IOException e) {
            emitter.completeWithError(e);
            return emitter;
        }

        streamingChatModel.chat(prompt, new StreamingChatResponseHandler() {
            @Override
            public void onPartialResponse(String partialResponse) {
                try {
                    emitter.send(SseEmitter.event().name("token").data(Map.of("text", partialResponse)));
                } catch (IOException e) {
                    emitter.completeWithError(e);
                }
            }

            @Override
            public void onCompleteResponse(ChatResponse completeResponse) {
                try {
                    emitter.send(SseEmitter.event().name("done").data("[DONE]"));
                    emitter.complete();
                } catch (IOException e) {
                    emitter.completeWithError(e);
                }
            }

            @Override
            public void onError(Throwable error) {
                emitter.completeWithError(error);
            }
        });

        return emitter;
    }
}
