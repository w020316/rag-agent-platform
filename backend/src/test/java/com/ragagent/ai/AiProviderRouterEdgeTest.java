package com.ragagent.ai;

import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.output.Response;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * v2.8.0 补充回归（QA）：
 * - 全部通道冷却时仍按「主通道 → 备用通道」原顺序兜底；
 * - 状态快照中的 lastError 对密钥片段脱敏；
 * - 解析 AI_FALLBACKS 时的异常输入边界（非法 baseUrl / 字段不足）不阻断其他条目。
 */
class AiProviderRouterEdgeTest {

    private static ChatLanguageModel okChat(String reply) {
        return new ChatLanguageModel() {
            @Override
            public ChatResponse chat(ChatRequest request) {
                return ChatResponse.builder().aiMessage(AiMessage.from(reply)).build();
            }

            @Override
            public Response<AiMessage> generate(List<ChatMessage> messages) {
                return Response.from(AiMessage.from(reply));
            }
        };
    }

    @Test
    void allCooling_shouldStillReturnCandidatesInOriginalOrder() {
        long[] now = {5_000_000L};
        AiProviderRuntime primary = new AiProviderRuntime(
                new ProviderSpec("primary", "", "", "chat-a", ""), "primary", okChat("a"), null, null);
        AiProviderRuntime backup = new AiProviderRuntime(
                new ProviderSpec("freeai", "http://127.0.0.1:8787/v1", "k", "freeai/auto", ""),
                "fallback", okChat("b"), null, null);
        AiProviderRouter router = new AiProviderRouter(
                List.of(primary, backup), 60_000L, 300_000L, () -> now[0]);

        router.recordFailure(primary, new RuntimeException("429 rate limit"));
        router.recordFailure(backup, new RuntimeException("503 Service Unavailable"));

        List<AiProviderRuntime> candidates = router.chatCandidates();
        assertEquals(2, candidates.size(), "全部冷却时仍应兜底尝试，而不是锁死整条链路");
        assertEquals("primary", candidates.get(0).name());
        assertEquals("freeai", candidates.get(1).name());
    }

    @Test
    void coolingProvider_shouldBeSkippedWhileHealthyProviderExists() {
        long[] now = {5_000_000L};
        AiProviderRuntime primary = new AiProviderRuntime(
                new ProviderSpec("primary", "", "", "chat-a", ""), "primary", okChat("a"), null, null);
        AiProviderRuntime backup = new AiProviderRuntime(
                new ProviderSpec("freeai", "http://127.0.0.1:8787/v1", "k", "freeai/auto", ""),
                "fallback", okChat("b"), null, null);
        AiProviderRouter router = new AiProviderRouter(
                List.of(primary, backup), 60_000L, 300_000L, () -> now[0]);

        router.recordFailure(primary, new RuntimeException("429 rate limit"));

        List<AiProviderRuntime> candidates = router.chatCandidates();
        assertEquals(1, candidates.size());
        assertEquals("freeai", candidates.get(0).name());

        // 冷却期结束后主通道自动恢复并排在前面
        now[0] += 61_000L;
        List<AiProviderRuntime> recovered = router.chatCandidates();
        assertEquals(2, recovered.size());
        assertEquals("primary", recovered.get(0).name());
    }

    @Test
    void snapshotLastError_shouldRedactSecretFragments() {
        AiProviderRuntime runtime = new AiProviderRuntime(
                new ProviderSpec("freeai", "http://127.0.0.1:8787/v1", "sk-proj-abcdef1234567890", "freeai/auto", ""),
                "fallback", null, null, null);
        runtime.recordFailure(new RuntimeException("401 Unauthorized: invalid key sk-proj-abcdef1234567890"),
                60_000L, 1_000_000L);

        AiProviderRouter router = new AiProviderRouter(List.of(runtime), 60_000L, 300_000L, () -> 1_000_000L);
        Map<String, Object> item = router.snapshot().get(0);

        String lastError = String.valueOf(item.get("lastError"));
        assertFalse(lastError.contains("abcdef1234567890"), "lastError 不应包含完整密钥");
        assertTrue(lastError.contains("sk-***"), lastError);
        assertFalse(item.containsKey("apiKey"));
        assertFalse(item.containsKey("baseUrl"));
    }

    @Test
    void parseFallbacks_invalidBaseUrlOrMissingFields_shouldNotBlockValidEntries() {
        String raw = "nohttp|ftp://example.com/v1|k|chat|emb;"
                + "short|http://x/v1|k;"
                + "ok|https://api.example.com/v1|k|chat-model|emb-model";
        List<ProviderSpec> specs = AiFallbackProperties.parse(raw);

        assertEquals(1, specs.size());
        assertEquals("ok", specs.get(0).name());
        assertEquals("emb-model", specs.get(0).embeddingModel());
    }
}
