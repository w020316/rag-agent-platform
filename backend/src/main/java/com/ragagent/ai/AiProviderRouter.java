package com.ragagent.ai;

import com.ragagent.common.ModelErrorMessages;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.LongSupplier;
import java.util.function.Predicate;

/**
 * 多上游模型路由（v2.8.0）：
 * - 候选通道按「主通道 → AI_FALLBACKS 顺序」排列；
 * - 429 / 5xx / 超时 / 连接失败时该通道进入冷却（优先 Retry-After，默认 60s，上限 300s），冷却期内跳过；
 * - 全部通道都在冷却时仍按原顺序兜底尝试，避免一次限流把整条链路锁死；
 * - 提供无密钥的状态快照给 GET /api/ai/providers。
 */
public class AiProviderRouter {

    private final List<AiProviderRuntime> providers;
    private final long defaultCooldownMs;
    private final long maxCooldownMs;
    private final LongSupplier clock;

    public AiProviderRouter(List<AiProviderRuntime> providers, long defaultCooldownMs, long maxCooldownMs) {
        this(providers, defaultCooldownMs, maxCooldownMs, System::currentTimeMillis);
    }

    public AiProviderRouter(List<AiProviderRuntime> providers, long defaultCooldownMs,
                            long maxCooldownMs, LongSupplier clock) {
        this.providers = providers == null ? List.of() : List.copyOf(providers);
        this.defaultCooldownMs = Math.max(defaultCooldownMs, 1000L);
        this.maxCooldownMs = Math.max(maxCooldownMs, this.defaultCooldownMs);
        this.clock = clock == null ? System::currentTimeMillis : clock;
    }

    public List<AiProviderRuntime> chatCandidates() {
        return candidates(AiProviderRuntime::hasChat);
    }

    public List<AiProviderRuntime> streamingChatCandidates() {
        return candidates(AiProviderRuntime::hasStreamingChat);
    }

    public List<AiProviderRuntime> embeddingCandidates() {
        return candidates(AiProviderRuntime::hasEmbedding);
    }

    private List<AiProviderRuntime> candidates(Predicate<AiProviderRuntime> capability) {
        long now = clock.getAsLong();
        List<AiProviderRuntime> capable = providers.stream().filter(capability).toList();
        List<AiProviderRuntime> available = new ArrayList<>();
        for (AiProviderRuntime runtime : capable) {
            if (runtime.isAvailable(now)) {
                available.add(runtime);
            }
        }
        if (!available.isEmpty()) {
            return List.copyOf(available);
        }
        // 所有通道均在冷却：按原顺序兜底尝试（热路径失败会很快返回），避免整条链路被一次限流锁死
        return capable;
    }

    public void recordSuccess(AiProviderRuntime runtime) {
        if (runtime != null) {
            runtime.recordSuccess();
        }
    }

    /** 记录通道故障并按 Retry-After/默认值计算冷却时长（毫秒），返回实际生效的冷却时长 */
    public long recordFailure(AiProviderRuntime runtime, Throwable error) {
        long now = clock.getAsLong();
        long cooldown = UpstreamFailure.retryAfterMillis(error);
        if (cooldown <= 0) {
            cooldown = defaultCooldownMs;
        }
        cooldown = Math.min(Math.max(cooldown, 1000L), maxCooldownMs);
        if (runtime != null) {
            runtime.recordFailure(error, cooldown, now);
        }
        return cooldown;
    }

    /** 全部候选失败时的统一友好文案：说明已尝试的通道数，并保留最后一个上游错误的中文解释 */
    public String allFailedMessage(String scenario, List<String> triedNames, Throwable lastError) {
        String base = ModelErrorMessages.friendly(lastError);
        int tried = triedNames == null ? providers.size() : triedNames.size();
        StringBuilder sb = new StringBuilder(base);
        sb.append("（").append(scenario).append("已尝试 ").append(Math.max(tried, 1)).append(" 个模型通道");
        if (triedNames != null && !triedNames.isEmpty()) {
            sb.append("：").append(String.join("、", triedNames));
        }
        sb.append("，均不可用，请稍后重试或检查模型服务配置）");
        return sb.toString();
    }

    /** GET /api/ai/providers 快照：不含 baseUrl / apiKey 等敏感信息 */
    public List<Map<String, Object>> snapshot() {
        long now = clock.getAsLong();
        List<Map<String, Object>> items = new ArrayList<>();
        for (AiProviderRuntime runtime : providers) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("name", runtime.name());
            item.put("role", runtime.role());
            item.put("model", runtime.modelName());
            item.put("status", runtime.currentStatus(now).name());
            item.put("cooldownRemainingSec", runtime.cooldownRemainingSec(now));
            item.put("lastError", runtime.getLastError());
            items.add(item);
        }
        return items;
    }
}
