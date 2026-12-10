package com.ragagent.observability;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.LongAdder;

/**
 * 轻量运行指标（进程内）：请求总数、失败数、失败路径 Top N。
 * 免费实例单进程部署，重启后归零，用于管理台健康概览足够。
 */
@Service
@RequiredArgsConstructor
public class MetricsService {

    private final LongAdder totalRequests = new LongAdder();
    private final LongAdder failedRequests = new LongAdder();
    private final ConcurrentHashMap<String, LongAdder> failedByPath = new ConcurrentHashMap<>();
    private final Instant startedAt = Instant.now();

    public void record(String path, int status) {
        totalRequests.increment();
        if (status >= 500) {
            failedRequests.increment();
            failedByPath.computeIfAbsent(normalize(path), k -> new LongAdder()).increment();
        }
    }

    private String normalize(String path) {
        if (path == null) return "unknown";
        // 去掉数字 ID，聚合到接口模板，避免每个 ID 单独计数
        return path.replaceAll("/\\d+", "/{id}");
    }

    public Map<String, Object> snapshot() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("startedAt", startedAt.toString());
        data.put("uptimeSeconds", Instant.now().getEpochSecond() - startedAt.getEpochSecond());
        data.put("totalRequests", totalRequests.sum());
        data.put("failedRequests", failedRequests.sum());
        Map<String, Long> top = new LinkedHashMap<>();
        failedByPath.entrySet().stream()
                .sorted((a, b) -> Long.compare(b.getValue().sum(), a.getValue().sum()))
                .limit(10)
                .forEach(e -> top.put(e.getKey(), e.getValue().sum()));
        data.put("failedByPath", top);
        return data;
    }
}
