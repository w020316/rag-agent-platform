package com.ragagent.ai;

import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.chat.StreamingChatLanguageModel;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.openai.OpenAiChatModel;
import dev.langchain4j.model.openai.OpenAiEmbeddingModel;
import dev.langchain4j.model.openai.OpenAiStreamingChatModel;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/**
 * AI 多上游故障转移装配（v2.8.0）：
 * - 主通道沿用现有 AI_BASE_URL / AI_API_KEY / AI_CHAT_MODEL / AI_EMBEDDING_* 配置（Spring Boot starter 自动装配的 OpenAi* 模型）；
 * - 备用通道由环境变量 AI_FALLBACKS 声明（name|baseUrl|apiKey|chatModel|embeddingModel，分号分隔）；
 * - 未配置 AI_FALLBACKS 时不创建任何备用模型，所有 @Primary 包装仅转发主通道，行为与旧版本一致。
 */
@Slf4j
@Configuration
public class AiFailoverConfig {

    @Value("${app.ai.fallbacks:}")
    private String fallbacksRaw;

    @Value("${app.ai.cooldown-seconds:60}")
    private long cooldownSeconds;

    @Value("${app.ai.max-cooldown-seconds:300}")
    private long maxCooldownSeconds;

    @Value("${app.ai.fallback-timeout-seconds:60}")
    private long fallbackTimeoutSeconds;

    @Value("${langchain4j.open-ai.chat-model.model-name:}")
    private String primaryChatModel;

    @Value("${langchain4j.open-ai.embedding-model.model-name:}")
    private String primaryEmbeddingModel;

    @Bean
    public AiProviderRouter aiProviderRouter(
            ObjectProvider<OpenAiChatModel> primaryChatProvider,
            ObjectProvider<OpenAiStreamingChatModel> primaryStreamingProvider,
            ObjectProvider<OpenAiEmbeddingModel> primaryEmbeddingProvider) {

        List<AiProviderRuntime> runtimes = new ArrayList<>();
        ProviderSpec primarySpec = new ProviderSpec(
                "primary", "", "", primaryChatModel, primaryEmbeddingModel);
        runtimes.add(new AiProviderRuntime(
                primarySpec,
                "primary",
                primaryChatProvider.getIfAvailable(),
                primaryStreamingProvider.getIfAvailable(),
                primaryEmbeddingProvider.getIfAvailable()));

        List<ProviderSpec> fallbackSpecs = AiFallbackProperties.parse(fallbacksRaw);
        for (ProviderSpec spec : fallbackSpecs) {
            try {
                OpenAiChatModel chat = OpenAiChatModel.builder()
                        .baseUrl(spec.baseUrl())
                        .apiKey(spec.apiKey())
                        .modelName(spec.chatModel())
                        .temperature(0.3)
                        .timeout(Duration.ofSeconds(Math.max(fallbackTimeoutSeconds, 5)))
                        .maxRetries(1)
                        .build();
                OpenAiStreamingChatModel streaming = OpenAiStreamingChatModel.builder()
                        .baseUrl(spec.baseUrl())
                        .apiKey(spec.apiKey())
                        .modelName(spec.chatModel())
                        .temperature(0.3)
                        .timeout(Duration.ofSeconds(Math.max(fallbackTimeoutSeconds * 2, 10)))
                        .build();
                OpenAiEmbeddingModel embedding = null;
                if (spec.hasEmbedding()) {
                    embedding = OpenAiEmbeddingModel.builder()
                            .baseUrl(spec.baseUrl())
                            .apiKey(spec.apiKey())
                            .modelName(spec.embeddingModel())
                            .timeout(Duration.ofSeconds(Math.max(fallbackTimeoutSeconds, 5)))
                            .maxRetries(1)
                            .build();
                }
                runtimes.add(new AiProviderRuntime(spec, "fallback", chat, streaming, embedding));
                log.info("AI fallback provider registered: name={}, chatModel={}, embeddingModel={}",
                        spec.name(), spec.chatModel(),
                        spec.hasEmbedding() ? spec.embeddingModel() : "-");
            } catch (Exception e) {
                log.warn("Failed to register AI fallback provider {}: {}", spec.name(), e.getMessage());
            }
        }
        log.info("AI provider router initialized: {} provider(s), cooldown={}s, maxCooldown={}s",
                runtimes.size(), cooldownSeconds, maxCooldownSeconds);
        return new AiProviderRouter(
                runtimes,
                Math.max(cooldownSeconds, 1) * 1000L,
                Math.max(maxCooldownSeconds, 1) * 1000L);
    }

    @Bean
    @Primary
    public ChatLanguageModel failoverChatLanguageModel(AiProviderRouter router) {
        return new FailoverChatLanguageModel(router);
    }

    @Bean
    @Primary
    public StreamingChatLanguageModel failoverStreamingChatLanguageModel(AiProviderRouter router) {
        return new FailoverStreamingChatLanguageModel(router);
    }

    @Bean
    @Primary
    public EmbeddingModel failoverEmbeddingModel(AiProviderRouter router) {
        return new FailoverEmbeddingModel(router);
    }
}
