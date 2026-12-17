package com.ragagent.security;

import com.ragagent.config.RuntimeConfigService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;

/**
 * 租户级滑动窗口限流：由 SecurityConfig 注入安全过滤链（JwtAuthFilter 之后），
 * 保证执行时 TenantContext 已就绪；同时输出 X-RateLimit-* 与 Retry-After 头。
 */
public class RateLimitFilter extends OncePerRequestFilter {

    private static final long WINDOW_MS = 60_000L;

    private final ConcurrentHashMap<Long, Deque<Long>> tenantWindows = new ConcurrentHashMap<>();
    private final RuntimeConfigService runtimeConfig;

    public RateLimitFilter(RuntimeConfigService runtimeConfig) {
        this.runtimeConfig = runtimeConfig;
    }

    /** 单测/无 Spring 上下文时的默认构造：固定 30 次/分钟 */
    public RateLimitFilter() {
        this.runtimeConfig = null;
    }

    private int limitPerMinute() {
        return runtimeConfig != null ? runtimeConfig.getRateLimitPerMinute() : 30;
    }

    /**
     * 对所有已认证业务接口生效（排除登录注册、管理员控制台、健康检查与公开分享）。
     * 读取类接口（如 GET /api/kb）同样计入配额，便于管理员通过降低配额立即验证限流。
     */
    private boolean isRateLimitedPath(String path) {
        if (!path.startsWith("/api/")) {
            return false;
        }
        return !(path.startsWith("/api/auth/")
                || path.startsWith("/api/admin/")
                || path.startsWith("/api/health")
                || path.startsWith("/api/share/"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String path = request.getRequestURI();
        TenantContext.UserPrincipal principal = TenantContext.get();
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())
                || principal == null
                || !isRateLimitedPath(path)) {
            filterChain.doFilter(request, response);
            return;
        }

        int limit = limitPerMinute();
        long now = System.currentTimeMillis();
        Decision decision = decide(TenantContext.getTenantId(), now, limit);

        response.setHeader("X-RateLimit-Limit", String.valueOf(limit));
        response.setHeader("X-RateLimit-Remaining", String.valueOf(Math.max(0, decision.remaining)));
        response.setHeader("X-RateLimit-Reset", String.valueOf((now + WINDOW_MS) / 1000));

        if (!decision.allowed) {
            long retryAfterSec = Math.max(1, (decision.retryAfterMs + 999) / 1000);
            response.setHeader("Retry-After", String.valueOf(retryAfterSec));
            response.setStatus(429);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"code\":429,\"message\":\"请求过于频繁（每分钟上限 " + limit
                    + " 次），请在 " + retryAfterSec + " 秒后重试\"}");
            return;
        }
        filterChain.doFilter(request, response);
    }

    public boolean allowRequest(Long tenantId, long nowMs) {
        return decide(tenantId, nowMs, limitPerMinute()).allowed;
    }

    private Decision decide(Long tenantId, long nowMs, int limit) {
        Deque<Long> deque = tenantWindows.computeIfAbsent(tenantId, k -> new ConcurrentLinkedDeque<>());
        boolean allowed;
        int remaining;
        long retryAfterMs = 0;
        synchronized (deque) {
            while (!deque.isEmpty() && nowMs - deque.peekFirst() >= WINDOW_MS) {
                deque.pollFirst();
            }
            if (deque.size() >= limit) {
                allowed = false;
                remaining = 0;
                Long oldest = deque.peekFirst();
                retryAfterMs = oldest != null ? WINDOW_MS - (nowMs - oldest) : WINDOW_MS;
            } else {
                deque.addLast(nowMs);
                allowed = true;
                remaining = limit - deque.size();
            }
        }
        if (tenantWindows.size() > 1000) {
            tenantWindows.entrySet().removeIf(e -> {
                Deque<Long> d = e.getValue();
                synchronized (d) {
                    return d.isEmpty() || nowMs - d.peekLast() >= WINDOW_MS;
                }
            });
        }
        return new Decision(allowed, remaining, retryAfterMs);
    }

    private record Decision(boolean allowed, int remaining, long retryAfterMs) {
    }
}
