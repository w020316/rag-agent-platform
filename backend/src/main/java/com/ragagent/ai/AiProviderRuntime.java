package com.ragagent.ai;

import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.chat.StreamingChatLanguageModel;
import dev.langchain4j.model.embedding.EmbeddingModel;
import lombok.extern.slf4j.Slf4j;

/**
 * 运行期模型通道：持有该通道对应的对话/流式对话/向量模型实例与其健康状态
 * （UP / COOLING / DOWN + 冷却截止时间 + 最近一次失败原因）。
 */
@Slf4j
public class AiProviderRuntime {

    public enum Status { UP, COOLING, DOWN }

    /** 连续失败达到该次数后状态升级为 DOWN（仍按冷却时间自动恢复） */
    private static final int DOWN_THRESHOLD = 3;

    private final ProviderSpec spec;
    private final String role;
    private final ChatLanguageModel chatModel;
    private final StreamingChatLanguageModel streamingChatModel;
    private final EmbeddingModel embeddingModel;

    private volatile Status status = Status.UP;
    private volatile long cooldownUntil = 0L;
    private volatile String lastError;
    private volatile int consecutiveFailures = 0;

    public AiProviderRuntime(ProviderSpec spec, String role,
                             ChatLanguageModel chatModel,
                             StreamingChatLanguageModel streamingChatModel,
                             EmbeddingModel embeddingModel) {
        this.spec = spec;
        this.role = role;
        this.chatModel = chatModel;
        this.streamingChatModel = streamingChatModel;
        this.embeddingModel = embeddingModel;
    }

    public String name() {
        return spec.name();
    }

    public String role() {
        return role;
    }

    public ProviderSpec spec() {
        return spec;
    }

    public ChatLanguageModel chatModel() {
        return chatModel;
    }

    public StreamingChatLanguageModel streamingChatModel() {
        return streamingChatModel;
    }

    public EmbeddingModel embeddingModel() {
        return embeddingModel;
    }

    public boolean hasChat() {
        return chatModel != null && spec.hasChat();
    }

    public boolean hasStreamingChat() {
        return streamingChatModel != null && spec.hasChat();
    }

    public boolean hasEmbedding() {
        return embeddingModel != null && spec.hasEmbedding();
    }

    /** 状态端点展示的模型名：优先对话模型，其次向量模型 */
    public String modelName() {
        if (spec.hasChat()) {
            return spec.chatModel();
        }
        return spec.embeddingModel();
    }

    public String getLastError() {
        return lastError;
    }

    public synchronized void recordSuccess() {
        consecutiveFailures = 0;
        status = Status.UP;
        cooldownUntil = 0L;
        lastError = null;
    }

    public synchronized void recordFailure(Throwable error, long cooldownMs, long nowMs) {
        consecutiveFailures++;
        cooldownUntil = nowMs + Math.max(cooldownMs, 1000L);
        lastError = sanitizeError(error);
        status = consecutiveFailures >= DOWN_THRESHOLD ? Status.DOWN : Status.COOLING;
        log.warn("AI provider {} failed ({} consecutive), cooling for {}ms: {}",
                spec.name(), consecutiveFailures, cooldownMs, lastError);
    }

    /** 冷却期结束后自动恢复可用（半开重试） */
    public synchronized boolean isAvailable(long nowMs) {
        if (status == Status.UP) {
            return true;
        }
        if (nowMs >= cooldownUntil) {
            status = Status.UP;
            cooldownUntil = 0L;
            return true;
        }
        return false;
    }

    public synchronized Status currentStatus(long nowMs) {
        if (status != Status.UP && nowMs >= cooldownUntil) {
            return Status.UP;
        }
        return status;
    }

    public synchronized long cooldownRemainingSec(long nowMs) {
        long remainMs = cooldownUntil - nowMs;
        if (remainMs <= 0) {
            return 0L;
        }
        return (remainMs + 999L) / 1000L;
    }

    /** 最近失败原因脱敏与截断（不外泄密钥片段、不撑爆状态接口） */
    static String sanitizeError(Throwable error) {
        if (error == null) {
            return null;
        }
        String message = error.getMessage();
        if (message == null || message.isBlank()) {
            message = error.getClass().getSimpleName();
        }
        String cleaned = message.replaceAll("\\s+", " ").trim();
        cleaned = cleaned.replaceAll("(?i)(sk-|gsk_|nxr_)[A-Za-z0-9_\\-]{4,}", "$1***");
        cleaned = cleaned.replaceAll("(?i)(api[-_]?key\\s*[=:]\\s*)[^\\s,;\"']+", "$1***");
        return cleaned.length() > 180 ? cleaned.substring(0, 180) + "…" : cleaned;
    }
}
