package com.ragagent.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;

@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private static final long WINDOW_MS = 60_000L;

    private final ConcurrentHashMap<Long, Deque<Long>> tenantWindows = new ConcurrentHashMap<>();
    private final com.ragagent.config.RuntimeConfigService runtimeConfig;

    public RateLimitFilter(com.ragagent.config.RuntimeConfigService runtimeConfig) {
        this.runtimeConfig = runtimeConfig;
    }

    /** 单测/无 Spring 上下文时的默认构造：固定 30 次/分钟 */
    public RateLimitFilter() {
        this.runtimeConfig = null;
    }

    private int limitPerMinute() {
        return runtimeConfig != null ? runtimeConfig.getRateLimitPerMinute() : 30;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String path = request.getRequestURI();
        boolean rateLimitedPath = path.startsWith("/api/chat/")
                || (path.startsWith("/api/kb/") && path.endsWith("/documents") && "POST".equalsIgnoreCase(request.getMethod()));

        if (rateLimitedPath && TenantContext.get() != null) {
            Long tenantId = TenantContext.getTenantId();
            if (!allowRequest(tenantId, System.currentTimeMillis())) {
                response.setStatus(429);
                response.setContentType("application/json;charset=UTF-8");
                response.getWriter().write("{\"code\":429,\"message\":\"请求过于频繁，请稍后再试\"}");
                return;
            }
        }
        filterChain.doFilter(request, response);
    }

    public boolean allowRequest(Long tenantId, long nowMs) {
        Deque<Long> deque = tenantWindows.computeIfAbsent(tenantId, k -> new ConcurrentLinkedDeque<>());
        synchronized (deque) {
            while (!deque.isEmpty() && nowMs - deque.peekFirst() >= WINDOW_MS) {
                deque.pollFirst();
            }
            if (deque.size() >= limitPerMinute()) {
                return false;
            }
            deque.addLast(nowMs);
        }
        if (tenantWindows.size() > 1000) {
            tenantWindows.entrySet().removeIf(e -> {
                Deque<Long> d = e.getValue();
                synchronized (d) {
                    return d.isEmpty() || nowMs - d.peekLast() >= WINDOW_MS;
                }
            });
        }
        return true;
    }
}
