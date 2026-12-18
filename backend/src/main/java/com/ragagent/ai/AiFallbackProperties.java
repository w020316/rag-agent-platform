package com.ragagent.ai;

import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * AI 多上游故障转移配置（v2.8.0）：
 * <pre>
 * AI_FALLBACKS=freeai|http://127.0.0.1:8787/v1|freeai|freeai/auto|freeai/auto;groq|https://api.groq.com/openai/v1|gsk_xxx|llama-3.3-70b-versatile|
 * </pre>
 * 分号分隔，条目格式 {@code name|baseUrl|apiKey|chatModel|embeddingModel}（embeddingModel 可空）。
 * 未配置时仅使用主通道，行为与旧版本完全一致。
 */
@Slf4j
@Data
@Component
@ConfigurationProperties(prefix = "app.ai")
public class AiFallbackProperties {

    /** 备用通道声明串（通常由环境变量 AI_FALLBACKS 注入） */
    private String fallbacks = "";

    /** 单通道故障后的默认冷却秒数（上游未返回 Retry-After 时使用） */
    private long cooldownSeconds = 60L;

    /** 冷却时长上限（秒），避免上游给出异常大的 Retry-After 把通道长期摘除 */
    private long maxCooldownSeconds = 300L;

    /** 备用通道单次请求超时（秒） */
    private long fallbackTimeoutSeconds = 60L;

    /**
     * 解析 AI_FALLBACKS 字符串为通道声明列表。
     * 非法条目跳过并记录告警，不阻断其余通道；空值返回空列表。
     */
    public static List<ProviderSpec> parse(String raw) {
        List<ProviderSpec> result = new ArrayList<>();
        if (raw == null || raw.isBlank()) {
            return result;
        }
        for (String entry : raw.split(";")) {
            String trimmed = entry.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            String[] parts = trimmed.split("\\|", -1);
            if (parts.length < 4) {
                log.warn("忽略格式不合法的 AI_FALLBACKS 条目（需为 name|baseUrl|apiKey|chatModel|embeddingModel）");
                continue;
            }
            String name = parts[0].trim();
            String baseUrl = parts[1].trim();
            String apiKey = parts[2].trim();
            String chatModel = parts[3].trim();
            String embeddingModel = parts.length > 4 ? parts[4].trim() : "";
            if (name.isEmpty() || baseUrl.isEmpty() || chatModel.isEmpty()) {
                log.warn("忽略字段不完整的 AI_FALLBACKS 条目: name={}", name);
                continue;
            }
            if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) {
                log.warn("忽略 baseUrl 非 http(s) 的 AI_FALLBACKS 条目: name={}", name);
                continue;
            }
            result.add(new ProviderSpec(
                    name,
                    baseUrl,
                    apiKey.isEmpty() ? "none" : apiKey,
                    chatModel,
                    embeddingModel));
        }
        return result;
    }
}
