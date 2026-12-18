package com.ragagent.ai;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class AiProviderRouterTest {

    @Test
    void parseFallbacks_shouldParseValidEntriesAndSkipInvalidOnes() {
        String raw = "freeai|http://127.0.0.1:8787/v1|freeai|freeai/auto|freeai/auto ; "
                + "groq|https://api.groq.com/openai/v1|gsk_xxx|llama-3.3-70b-versatile| ; "
                + "bad-entry ; "
                + "|https://x/v1|k|m| ; "
                + "local|http://127.0.0.1:8001|k|chat|";
        List<ProviderSpec> specs = AiFallbackProperties.parse(raw);
        assertEquals(3, specs.size());
        assertEquals("freeai", specs.get(0).name());
        assertEquals("freeai/auto", specs.get(0).embeddingModel());
        assertEquals("groq", specs.get(1).name());
        assertFalse(specs.get(1).hasEmbedding());
        assertEquals("local", specs.get(2).name());
        assertTrue(AiFallbackProperties.parse("").isEmpty());
        assertTrue(AiFallbackProperties.parse(null).isEmpty());
    }

    @Test
    void parseFallbacks_shouldNormalizeBlankApiKeyToPlaceholder() {
        List<ProviderSpec> specs = AiFallbackProperties.parse("anon|http://127.0.0.1:8787/v1||freeai/auto|");
        assertEquals(1, specs.size());
        assertEquals("none", specs.get(0).apiKey());
    }

    @Test
    void cooldown_shouldFollowRetryAfterThenRecoverAfterCooldown() {
        long[] now = {1_000_000L};
        AiProviderRuntime runtime = new AiProviderRuntime(
                new ProviderSpec("p1", "http://x", "k", "m", ""), "primary", null, null, null);
        AiProviderRouter router = new AiProviderRouter(List.of(runtime), 60_000L, 300_000L, () -> now[0]);

        assertTrue(router.chatCandidates().isEmpty(), "无对话模型时不应产生候选");

        // 无 Retry-After：默认 60s 冷却
        long cooldown = router.recordFailure(runtime, new RuntimeException("HTTP 503 Service Unavailable"));
        assertEquals(60_000L, cooldown);
        assertEquals(AiProviderRuntime.Status.COOLING, runtime.currentStatus(now[0]));
        assertEquals(60L, runtime.cooldownRemainingSec(now[0]));
        assertTrue(runtime.getLastError().contains("503"));

        // 冷却期内不可用；冷却结束后自动恢复
        now[0] += 60_000L;
        assertEquals(AiProviderRuntime.Status.UP, runtime.currentStatus(now[0]));
        assertEquals(0L, runtime.cooldownRemainingSec(now[0]));

        // 优先遵循 Retry-After（12 秒），且不超过上限
        long retryAfterCooldown = router.recordFailure(runtime,
                new RuntimeException("429 Too Many Requests, Retry-After: 12"));
        assertEquals(12_000L, retryAfterCooldown);
        assertEquals(12L, runtime.cooldownRemainingSec(now[0]));

        // 超长 Retry-After 会被上限钳制
        long capped = router.recordFailure(runtime,
                new RuntimeException("429 rate limit, retry-after: 99999"));
        assertEquals(300_000L, capped);
    }

    @Test
    void consecutiveFailures_shouldEscalateToDownAndSuccessResets() {
        long[] now = {5_000_000L};
        AiProviderRuntime runtime = new AiProviderRuntime(
                new ProviderSpec("p1", "http://x", "k", "m", ""), "fallback", null, null, null);
        AiProviderRouter router = new AiProviderRouter(List.of(runtime), 60_000L, 300_000L, () -> now[0]);
        router.recordFailure(runtime, new RuntimeException("429"));
        router.recordFailure(runtime, new RuntimeException("429"));
        assertEquals(AiProviderRuntime.Status.COOLING, runtime.currentStatus(now[0]));
        router.recordFailure(runtime, new RuntimeException("429"));
        assertEquals(AiProviderRuntime.Status.DOWN, runtime.currentStatus(now[0]));
        router.recordSuccess(runtime);
        assertEquals(AiProviderRuntime.Status.UP, runtime.currentStatus(now[0]));
        assertNull(runtime.getLastError());
    }

    @Test
    void snapshot_shouldNotExposeSecrets() {
        AiProviderRuntime runtime = new AiProviderRuntime(
                new ProviderSpec("freeai", "http://127.0.0.1:8787/v1", "super-secret-key", "freeai/auto", "freeai/auto"),
                "fallback", null, null, null);
        runtime.recordFailure(new RuntimeException("401 invalid api key api_key=super-secret-key"),
                60_000L, 1_000_000L);
        AiProviderRouter router = new AiProviderRouter(List.of(runtime), 60_000L, 300_000L, () -> 1_000_000L);
        List<Map<String, Object>> snapshot = router.snapshot();
        assertEquals(1, snapshot.size());
        Map<String, Object> item = snapshot.get(0);
        assertEquals("freeai", item.get("name"));
        assertEquals("fallback", item.get("role"));
        assertEquals("freeai/auto", item.get("model"));
        assertEquals("COOLING", item.get("status"));
        assertEquals(60L, item.get("cooldownRemainingSec"));
        assertNotNull(item.get("lastError"));
        String serialized = item.toString();
        assertFalse(serialized.contains("super-secret-key"), "状态快照不得包含 apiKey 明文");
        assertFalse(serialized.contains("127.0.0.1"), "状态快照不得包含 baseUrl");
    }
}
