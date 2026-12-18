package com.ragagent.ai;

import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.chat.StreamingChatLanguageModel;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.openai.OpenAiChatModel;
import dev.langchain4j.model.openai.OpenAiEmbeddingModel;
import dev.langchain4j.model.openai.OpenAiStreamingChatModel;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.support.PropertySourcesPlaceholderConfigurer;
import org.springframework.core.env.MapPropertySource;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * v2.8.0 / P3-23 补充回归（QA）：AiFailoverConfig 的 Spring 装配验证。
 * 使用最小 AnnotationConfigApplicationContext（不连数据库）确认：
 * - @Primary 的包装 Bean 按类型注入可生效；
 * - 主通道指向自动装配的 OpenAI 兼容模型（OpenAi*Bean）；
 * - AI_FALLBACKS 为空时仅主通道（与旧版行为一致），配置后追加备用通道且不含密钥。
 */
class AiFailoverConfigTest {

    @Configuration
    static class PlaceholderSupport {
        @Bean
        static PropertySourcesPlaceholderConfigurer propertySourcesPlaceholderConfigurer() {
            return new PropertySourcesPlaceholderConfigurer();
        }
    }

    private static OpenAiChatModel chatModel() {
        return OpenAiChatModel.builder()
                .baseUrl("http://127.0.0.1:9/v1")
                .apiKey("test-key")
                .modelName("primary-chat")
                .build();
    }

    private static OpenAiStreamingChatModel streamingModel() {
        return OpenAiStreamingChatModel.builder()
                .baseUrl("http://127.0.0.1:9/v1")
                .apiKey("test-key")
                .modelName("primary-chat")
                .build();
    }

    private static OpenAiEmbeddingModel embeddingModel() {
        return OpenAiEmbeddingModel.builder()
                .baseUrl("http://127.0.0.1:9/v1")
                .apiKey("test-key")
                .modelName("primary-embed")
                .build();
    }

    private AnnotationConfigApplicationContext context(String fallbacks) {
        AnnotationConfigApplicationContext ctx = new AnnotationConfigApplicationContext();
        Map<String, Object> props = new HashMap<>();
        props.put("app.ai.fallbacks", fallbacks);
        props.put("app.ai.cooldown-seconds", "60");
        props.put("app.ai.max-cooldown-seconds", "300");
        props.put("app.ai.fallback-timeout-seconds", "60");
        props.put("langchain4j.open-ai.chat-model.model-name", "primary-chat");
        props.put("langchain4j.open-ai.embedding-model.model-name", "primary-embed");
        ctx.getEnvironment().getPropertySources().addFirst(new MapPropertySource("qa-test", props));
        ctx.registerBean("openAiChatModel", OpenAiChatModel.class, AiFailoverConfigTest::chatModel);
        ctx.registerBean("openAiStreamingChatModel", OpenAiStreamingChatModel.class,
                AiFailoverConfigTest::streamingModel);
        ctx.registerBean("openAiEmbeddingModel", OpenAiEmbeddingModel.class, AiFailoverConfigTest::embeddingModel);
        ctx.register(PlaceholderSupport.class, AiFailoverConfig.class);
        ctx.refresh();
        return ctx;
    }

    @Test
    void withoutFallbacks_shouldExposePrimaryOnlyFailoverWrappers() {
        try (AnnotationConfigApplicationContext ctx = context("")) {
            assertInstanceOf(FailoverChatLanguageModel.class, ctx.getBean(ChatLanguageModel.class));
            assertInstanceOf(FailoverStreamingChatLanguageModel.class, ctx.getBean(StreamingChatLanguageModel.class));
            assertInstanceOf(FailoverEmbeddingModel.class, ctx.getBean(EmbeddingModel.class));

            AiProviderRouter router = ctx.getBean(AiProviderRouter.class);
            List<Map<String, Object>> snapshot = router.snapshot();
            assertEquals(1, snapshot.size());
            assertEquals("primary", snapshot.get(0).get("name"));
            assertEquals("primary-chat", snapshot.get(0).get("model"));
            assertEquals("UP", snapshot.get(0).get("status"));

            // 备用/主通道 capability 均可用
            assertEquals(1, router.chatCandidates().size());
            assertEquals(1, router.streamingChatCandidates().size());
            assertEquals(1, router.embeddingCandidates().size());
        }
    }

    @Test
    void withFallbacks_shouldRegisterBackupProvidersAfterPrimary() {
        String fallbacks = "backup|http://127.0.0.1:9/v1|secret-backup-key|backup-chat|backup-embed";
        try (AnnotationConfigApplicationContext ctx = context(fallbacks)) {
            AiProviderRouter router = ctx.getBean(AiProviderRouter.class);
            List<Map<String, Object>> snapshot = router.snapshot();

            assertEquals(2, snapshot.size());
            assertEquals("primary", snapshot.get(0).get("name"));
            assertEquals("primary", snapshot.get(0).get("role"));
            assertEquals("backup", snapshot.get(1).get("name"));
            assertEquals("fallback", snapshot.get(1).get("role"));
            assertEquals("backup-chat", snapshot.get(1).get("model"));
            // 快照绝不泄漏备用通道密钥或地址
            String serialized = snapshot.toString();
            assertFalse(serialized.contains("secret-backup-key"));
            assertFalse(serialized.contains("127.0.0.1"));

            List<AiProviderRuntime> chatCandidates = router.chatCandidates();
            assertEquals(2, chatCandidates.size());
            assertEquals("primary", chatCandidates.get(0).name());
            assertEquals("backup", chatCandidates.get(1).name());
            assertEquals(2, router.embeddingCandidates().size());
        }
    }
}
