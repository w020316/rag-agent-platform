package com.ragagent.config;

import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 运行时配置：阈值、限流等可在管理台调整，无需改环境变量重启。
 * 采用 30 秒本地缓存，避免每个请求都查库。
 */
@Service
@RequiredArgsConstructor
public class RuntimeConfigService {

    public static final String KEY_MIN_SCORE = "rag.retrieval.min-score";
    public static final String KEY_RATE_LIMIT = "rate.limit.per-minute";
    public static final String KEY_TRACE_RETENTION = "trace.retention.days";

    private final JdbcTemplate jdbcTemplate;

    @Value("${rag.retrieval.min-score:0.5}")
    private double defaultMinScore;

    private volatile Map<String, String> cache = Map.of();
    private volatile long cachedAt = 0L;

    private Map<String, String> values() {
        long now = System.currentTimeMillis();
        if (now - cachedAt > 30_000L) {
            try {
                Map<String, String> loaded = new LinkedHashMap<>();
                jdbcTemplate.query("SELECT config_key, config_value FROM sys_config",
                        rs -> {
                            loaded.put(rs.getString("config_key"), rs.getString("config_value"));
                        });
                cache = loaded;
                cachedAt = now;
            } catch (Exception ignored) {
                // 表尚未初始化时使用默认值
            }
        }
        return cache;
    }

    public double getMinScore() {
        try {
            String v = values().get(KEY_MIN_SCORE);
            return v != null ? Double.parseDouble(v) : defaultMinScore;
        } catch (Exception e) {
            return defaultMinScore;
        }
    }

    public int getRateLimitPerMinute() {
        try {
            String v = values().get(KEY_RATE_LIMIT);
            return v != null ? Math.max(1, Integer.parseInt(v)) : 30;
        } catch (Exception e) {
            return 30;
        }
    }

    /** Trace 保留天数：1~365，非法或越界回退 30 天 */
    public int getTraceRetentionDays() {
        try {
            String v = values().get(KEY_TRACE_RETENTION);
            if (v == null) return 30;
            int days = Integer.parseInt(v.trim());
            return days >= 1 && days <= 365 ? days : 30;
        } catch (Exception e) {
            return 30;
        }
    }

    public Map<String, String> all() {
        return new LinkedHashMap<>(values());
    }

    public void set(String key, String value) {
        Integer updated = jdbcTemplate.update(
                "UPDATE sys_config SET config_value = ?, updated_at = NOW() WHERE config_key = ?", value, key);
        if (updated == null || updated == 0) {
            jdbcTemplate.update(
                    "INSERT INTO sys_config (config_key, config_value, updated_at) VALUES (?, ?, NOW())", key, value);
        }
        cachedAt = 0L;
    }
}
