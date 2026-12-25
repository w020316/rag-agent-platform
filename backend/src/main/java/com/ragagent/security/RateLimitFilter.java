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
 * 分级滑动窗口限流（用户维度 + 类别隔离，避免同租户成员互挤）：
 * - heavy：重资源 POST，配额 = 管理员配置每分钟上限（默认 30）；
 * - light：其余业务 GET/HEAD，配额 = max(limit*10, 200)；
 * - write：其余普通业务写请求，配额 = max(limit*3, 60)；
 * - 匿名认证敏感端点按 IP 桶限流（login/register 20/min，找回密码 5/min）。
 */
public class RateLimitFilter extends OncePerRequestFilter {

    private static final long WINDOW_MS = 60_000L;
    static final int MAX_KEYS = 10_000;
    static final int EVICT_BATCH = 3_000;
    private static final long SWEEP_INTERVAL_MS = 30_000L;

    private final ConcurrentHashMap<String, Deque<Long>> windows = new ConcurrentHashMap<>();
    private final java.util.concurrent.atomic.AtomicLong lastSweepAt = new java.util.concurrent.atomic.AtomicLong(0L);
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

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String path = request.getRequestURI();
        String method = request.getMethod().toUpperCase();
        if ("OPTIONS".equals(method) || !path.startsWith("/api/")
                || path.startsWith("/api/admin/") || path.startsWith("/api/health")) {
            filterChain.doFilter(request, response);
            return;
        }

        boolean shareAccessPost = "POST".equals(method) && SHARE_ACCESS_RE.matcher(path).matches();
        if (path.startsWith("/api/share/") && !shareAccessPost) {
            filterChain.doFilter(request, response);
            return;
        }

        TenantContext.UserPrincipal principal = TenantContext.get();
        String bucketKey;
        int limit;

        if (shareAccessPost) {
            // 公开分享密码防爆破：按 token + IP 限制 10 次/分钟
            limit = 10;
            String tokenPart = path.substring("/api/share/".length(), path.length() - "/access".length());
            bucketKey = "share-access:" + tokenPart + ":" + clientIp(request);
        } else if (isAuthIpEndpoint(path)) {
            if (!"POST".equals(method)) {
                // 非 POST 的 /api/auth/login 等路径交由路由层返回 405，不占匿名 IP 认证桶
                filterChain.doFilter(request, response);
                return;
            }
            limit = isForgotPath(path) ? 5 : 20;
            bucketKey = "auth-ip:" + (isForgotPath(path) ? "forgot:" : "login:") + clientIp(request);
        } else if (path.startsWith("/api/auth/") && !"/api/auth/me".equals(path)
                && !"/api/auth/logout".equals(path)) {
            // 其余认证路径：匿名请求也按 IP 兜底限流，防刷 reset-password 等端点
            if (principal == null) {
                limit = Math.max(limitPerMinute(), 20);
                bucketKey = "auth-anon:" + clientIp(request);
            } else {
                limit = Math.max(limitPerMinute() * 10, 200);
                bucketKey = "light:" + principal.getUserId();
            }
        } else {
            if (principal == null) {
                filterChain.doFilter(request, response);
                return;
            }
            int base = limitPerMinute();
            if (isHeavy(method, path)) {
                limit = base;
                bucketKey = "heavy:" + principal.getUserId();
            } else if ("GET".equals(method) || "HEAD".equals(method)) {
                limit = Math.max(base * 10, 200);
                bucketKey = "light:" + principal.getUserId();
            } else {
                limit = Math.max(base * 3, 60);
                bucketKey = "write:" + principal.getUserId();
            }
        }

        long now = System.currentTimeMillis();
        Decision decision = decide(bucketKey, now, limit);

        response.setHeader("X-RateLimit-Limit", String.valueOf(limit));
        response.setHeader("X-RateLimit-Remaining", String.valueOf(Math.max(0, decision.remaining())));
        response.setHeader("X-RateLimit-Reset", String.valueOf(decision.resetEpochSeconds()));

        if (!decision.allowed()) {
            long retryAfterSec = Math.max(1, (decision.retryAfterMs() + 999) / 1000);
            response.setHeader("Retry-After", String.valueOf(retryAfterSec));
            response.setStatus(429);
            response.setContentType("application/json;charset=UTF-8");
            String prefix = (isForgotPath(path) || shareAccessPost) ? "操作过于频繁" : "请求过于频繁";
            response.getWriter().write("{\"code\":429,\"message\":\"" + prefix + "（每分钟上限 " + limit
                    + " 次），请在 " + retryAfterSec + " 秒后重试\"}");
            return;
        }
        filterChain.doFilter(request, response);
    }

    private boolean isAuthIpEndpoint(String path) {
        return "/api/auth/login".equals(path) || "/api/auth/register".equals(path)
                || isForgotPath(path) || "/api/auth/reset-password".equals(path);
    }

    private boolean isForgotPath(String path) {
        return "/api/auth/forgot".equals(path) || "/api/auth/forgot-password".equals(path);
    }

    private static final java.util.regex.Pattern SHARE_ACCESS_RE =
            java.util.regex.Pattern.compile("^/api/share/[^/]+/access$");

    private boolean isHeavy(String method, String path) {
        if (!"POST".equals(method)) return false;
        return "/api/chat/stream".equals(path)
                || path.matches("^/api/(kb|kbs)/\\d+/search-debug$")
                || "/api/evaluations/batch".equals(path)
                || path.matches("^/api/mcp/tools/[^/]+/test$");
    }

    /** 仅当前置网关确认剥离外部 XFF 并显式开启 RATE_LIMIT_TRUST_XFF=true 时才采信代理头 */
    private boolean trustXff() {
        String v = System.getProperty("RATE_LIMIT_TRUST_XFF");
        if (v == null) v = System.getenv("RATE_LIMIT_TRUST_XFF");
        return Boolean.parseBoolean(v);
    }

    private String clientIp(HttpServletRequest request) {
        String raw = request.getRemoteAddr();
        if (trustXff()) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                raw = forwarded.split(",")[0].trim();
            }
        }
        if (raw == null) return "unknown";
        // 过滤控制字符并限制长度，避免日志/Map key 异常
        String cleaned = raw.replaceAll("[\\p{Cntrl}]", "");
        return cleaned.length() > 45 ? cleaned.substring(0, 45) : cleaned;
    }

    /** 保留旧签名（重接口配额语义） */
    public boolean allowRequest(Long tenantId, long nowMs) {
        return decide("heavy:legacy:" + tenantId, nowMs, limitPerMinute()).allowed();
    }

    public boolean allowRequest(String bucketKey, long nowMs, int limit) {
        return decide(bucketKey, nowMs, limit).allowed();
    }

    private Decision decide(String bucketKey, long nowMs, int limit) {
        Deque<Long> deque = windows.computeIfAbsent(bucketKey, k -> new ConcurrentLinkedDeque<>());
        boolean allowed;
        int remaining;
        long retryAfterMs = 0;
        long resetEpochSeconds;
        synchronized (deque) {
            while (!deque.isEmpty() && nowMs - deque.peekFirst() >= WINDOW_MS) {
                deque.pollFirst();
            }
            if (deque.size() >= limit) {
                allowed = false;
                remaining = 0;
                Long oldest = deque.peekFirst();
                retryAfterMs = oldest != null ? Math.max(0, WINDOW_MS - (nowMs - oldest)) : WINDOW_MS;
            } else {
                deque.addLast(nowMs);
                allowed = true;
                remaining = limit - deque.size();
            }
            Long oldest = deque.peekFirst();
            resetEpochSeconds = oldest != null
                    ? (oldest + WINDOW_MS + 999) / 1000
                    : (nowMs + WINDOW_MS) / 1000;
        }
        maintainWindows(nowMs);
        return new Decision(allowed, remaining, retryAfterMs, resetEpochSeconds);
    }

    /**
     * 防内存膨胀维护：过期扫描限频 30s 一次（CAS 抢占执行权，避免并发请求重复全表扫描）；
     * key 总数超过 MAX_KEYS 时无序批量驱逐固定 EVICT_BATCH 个 key（O(EVICT_BATCH) 弱一致迭代，禁止全表排序）。
     */
    private void maintainWindows(long nowMs) {
        long last = lastSweepAt.get();
        if (nowMs - last >= SWEEP_INTERVAL_MS && lastSweepAt.compareAndSet(last, nowMs)) {
            windows.entrySet().removeIf(e -> {
                Deque<Long> d = e.getValue();
                synchronized (d) {
                    return d.isEmpty() || nowMs - d.peekLast() >= WINDOW_MS;
                }
            });
        }
        if (windows.size() > MAX_KEYS) {
            evictBatch();
        }
    }

    int evictBatch() {
        int removed = 0;
        java.util.Iterator<java.util.Map.Entry<String, Deque<Long>>> it = windows.entrySet().iterator();
        while (it.hasNext() && removed < EVICT_BATCH) {
            java.util.Map.Entry<String, Deque<Long>> entry = it.next();
            if (windows.remove(entry.getKey(), entry.getValue())) {
                removed++;
            }
        }
        return removed;
    }

    int windowCount() {
        return windows.size();
    }

    private record Decision(boolean allowed, int remaining, long retryAfterMs, long resetEpochSeconds) {
    }
}
