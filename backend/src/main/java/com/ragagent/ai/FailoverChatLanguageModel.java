package com.ragagent.ai;

import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.request.ChatRequestParameters;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.output.Response;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * 非流式对话的多通道故障转移包装：
 * 按主通道 → 备用通道顺序尝试；遇到 429/5xx/超时/连接失败时标记该通道冷却并切换下一个；
 * 非瞬时错误（如 400 参数错误）直接抛出，不污染通道状态。
 */
public class FailoverChatLanguageModel implements ChatLanguageModel {

    private final AiProviderRouter router;

    public FailoverChatLanguageModel(AiProviderRouter router) {
        this.router = router;
    }

    @Override
    public ChatResponse chat(ChatRequest request) {
        List<AiProviderRuntime> candidates = router.chatCandidates();
        if (candidates.isEmpty()) {
            throw new AiRoutingException("当前未配置可用的对话模型通道，请检查 AI_BASE_URL / AI_API_KEY / AI_CHAT_MODEL 配置");
        }
        List<String> tried = new ArrayList<>();
        Throwable lastError = null;
        for (AiProviderRuntime provider : candidates) {
            try {
                ChatResponse response = provider.chatModel().chat(request);
                router.recordSuccess(provider);
                return response;
            } catch (RuntimeException e) {
                lastError = e;
                tried.add(provider.name());
                if (UpstreamFailure.isRetryable(e)) {
                    router.recordFailure(provider, e);
                    continue;
                }
                throw e;
            }
        }
        throw new AiRoutingException(router.allFailedMessage("对话", tried, lastError));
    }

    @Override
    public Response<AiMessage> generate(List<ChatMessage> messages) {
        ChatRequest request = ChatRequest.builder().messages(messages).build();
        ChatResponse response = chat(request);
        return Response.from(response.aiMessage(), response.tokenUsage(), response.finishReason());
    }

    @Override
    public ChatRequestParameters defaultRequestParameters() {
        List<AiProviderRuntime> candidates = router.chatCandidates();
        return candidates.isEmpty() ? null : candidates.get(0).chatModel().defaultRequestParameters();
    }

    @Override
    public Set<dev.langchain4j.model.chat.Capability> supportedCapabilities() {
        List<AiProviderRuntime> candidates = router.chatCandidates();
        return candidates.isEmpty() ? Set.of() : candidates.get(0).chatModel().supportedCapabilities();
    }
}
