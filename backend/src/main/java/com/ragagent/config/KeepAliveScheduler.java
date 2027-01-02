package com.ragagent.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * 保活自 ping（P0-01 / M-01）：
 * Render 免费实例在 15 分钟无入站流量后会休眠，再次访问需 2–4 分钟冷启动并可能返回 503/502。
 * 开启 KEEP_ALIVE_ENABLED=true 且配置 KEEP_ALIVE_URL（本服务公网地址）后，
 * 定时经公网 URL 请求自身 /api/health/live，产生真实入站流量以避免休眠。
 *
 * 说明：自 ping 走公网入口（经过 Render 路由），与外部探活等价；失败仅记日志，不影响业务。
 */
@Component
@ConditionalOnProperty(name = "app.keep-alive.enabled", havingValue = "true")
public class KeepAliveScheduler {

    private static final Logger log = LoggerFactory.getLogger(KeepAliveScheduler.class);

    private final String baseUrl;
    private final HttpClient httpClient;

    public KeepAliveScheduler(
            @Value("${app.keep-alive.url:}") String baseUrl,
            @Value("${app.keep-alive.interval-ms:600000}") long intervalMs
    ) {
        String trimmed = baseUrl == null ? "" : baseUrl.trim().replaceAll("/+$", "");
        this.baseUrl = trimmed;
        // 自 ping 请求必须短超时：探活挂起时下一轮重试即可，绝不占用业务线程
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
        if (trimmed.isEmpty()) {
            log.warn("保活已启用但未配置 app.keep-alive.url，自 ping 将不会执行。请在环境变量 KEEP_ALIVE_URL 中配置本服务公网地址。");
        } else {
            log.info("保活自 ping 已启用：{} /api/health/live，间隔 {} ms", trimmed, intervalMs);
        }
    }

    /** 默认每 10 分钟一次（可用 KEEP_ALIVE_INTERVAL_MS 覆盖），低于 Render 15 分钟休眠阈值 */
    @Scheduled(fixedDelayString = "${app.keep-alive.interval-ms:600000}", initialDelayString = "${app.keep-alive.initial-delay-ms:120000}")
    public void pingSelf() {
        if (baseUrl.isEmpty()) {
            return;
        }
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + "/api/health/live"))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", "nexusrag-keepalive")
                    .GET()
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 200) {
                log.debug("保活自 ping 成功：200");
            } else {
                log.warn("保活自 ping 返回非 200：{}（实例可能正在冷启动，等待下一轮重试）", response.statusCode());
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            log.warn("保活自 ping 失败（不影响业务，等待下一轮重试）：{}", e.getMessage());
        }
    }
}
