package com.ragagent.ai;

import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.model.StreamingResponseHandler;
import dev.langchain4j.model.chat.StreamingChatLanguageModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.request.ChatRequestParameters;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.chat.response.StreamingChatResponseHandler;
import dev.langchain4j.model.output.Response;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 流式对话的多通道故障转移包装：
 * 只有在「尚未向调用方输出任何 token」之前才允许切换下一个通道；
 * 一旦已经输出过 token，后续错误直接交给调用方（由现有 error 事件处理），避免回答拼接错乱。
 */
public class FailoverStreamingChatLanguageModel implements StreamingChatLanguageModel {

    private final AiProviderRouter router;

    public FailoverStreamingChatLanguageModel(AiProviderRouter router) {
        this.router = router;
    }

    @Override
    public void chat(ChatRequest request, StreamingChatResponseHandler handler) {
        List<AiProviderRuntime> candidates = router.streamingChatCandidates();
        if (candidates.isEmpty()) {
            handler.onError(new AiRoutingException(
                    "当前未配置可用的流式对话模型通道，请检查 AI_BASE_URL / AI_API_KEY / AI_CHAT_MODEL 配置"));
            return;
        }
        attempt(candidates, 0, request, handler, new ArrayList<>(), null);
    }

    private void attempt(List<AiProviderRuntime> candidates, int index, ChatRequest request,
                         StreamingChatResponseHandler downstream, List<String> tried, Throwable lastError) {
        if (index >= candidates.size()) {
            downstream.onError(new AiRoutingException(router.allFailedMessage("流式对话", tried, lastError)));
            return;
        }
        AiProviderRuntime provider = candidates.get(index);
        AtomicBoolean tokenEmitted = new AtomicBoolean(false);
        AtomicBoolean settled = new AtomicBoolean(false);
        try {
            provider.streamingChatModel().chat(request, new StreamingChatResponseHandler() {
                @Override
                public void onPartialResponse(String partialResponse) {
                    if (settled.get()) {
                        return;
                    }
                    tokenEmitted.set(true);
                    downstream.onPartialResponse(partialResponse);
                }

                @Override
                public void onCompleteResponse(ChatResponse completeResponse) {
                    if (!settled.compareAndSet(false, true)) {
                        return;
                    }
                    router.recordSuccess(provider);
                    downstream.onCompleteResponse(completeResponse);
                }

                @Override
                public void onError(Throwable error) {
                    if (!settled.compareAndSet(false, true)) {
                        return;
                    }
                    if (!tokenEmitted.get() && UpstreamFailure.isRetryable(error)) {
                        router.recordFailure(provider, error);
                        tried.add(provider.name());
                        attempt(candidates, index + 1, request, downstream, tried, error);
                        return;
                    }
                    if (UpstreamFailure.isRetryable(error)) {
                        router.recordFailure(provider, error);
                    }
                    downstream.onError(error);
                }
            });
        } catch (RuntimeException e) {
            if (settled.compareAndSet(false, true)) {
                if (!tokenEmitted.get() && UpstreamFailure.isRetryable(e)) {
                    router.recordFailure(provider, e);
                    tried.add(provider.name());
                    attempt(candidates, index + 1, request, downstream, tried, e);
                    return;
                }
                downstream.onError(e);
            }
        }
    }

    @Override
    public void generate(List<ChatMessage> messages, StreamingResponseHandler<AiMessage> handler) {
        ChatRequest request = ChatRequest.builder().messages(messages).build();
        chat(request, new StreamingChatResponseHandler() {
            @Override
            public void onPartialResponse(String partialResponse) {
                handler.onNext(partialResponse);
            }

            @Override
            public void onCompleteResponse(ChatResponse completeResponse) {
                handler.onComplete(Response.from(
                        completeResponse.aiMessage(),
                        completeResponse.tokenUsage(),
                        completeResponse.finishReason()));
            }

            @Override
            public void onError(Throwable error) {
                handler.onError(error);
            }
        });
    }

    @Override
    public ChatRequestParameters defaultRequestParameters() {
        List<AiProviderRuntime> candidates = router.streamingChatCandidates();
        return candidates.isEmpty() ? null : candidates.get(0).streamingChatModel().defaultRequestParameters();
    }

    @Override
    public Set<dev.langchain4j.model.chat.Capability> supportedCapabilities() {
        List<AiProviderRuntime> candidates = router.streamingChatCandidates();
        return candidates.isEmpty() ? Set.of() : candidates.get(0).streamingChatModel().supportedCapabilities();
    }
}
