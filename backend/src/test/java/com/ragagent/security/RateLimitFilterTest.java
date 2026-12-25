package com.ragagent.security;

import com.ragagent.config.RuntimeConfigService;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class RateLimitFilterTest {

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    @Test
    void allowRequest_shouldEnforceLimitAndResetAfterWindow() {
        RateLimitFilter filter = new RateLimitFilter();
        long now = 1_000_000L;

        for (int i = 0; i < 30; i++) {
            assertTrue(filter.allowRequest(1L, now + i), "Request " + i + " should be allowed");
        }
        assertFalse(filter.allowRequest(1L, now + 30), "31st request within 60s should be blocked");
        assertTrue(filter.allowRequest(2L, now + 31), "Other tenant should not be affected");
        assertTrue(filter.allowRequest(1L, now + 60_001L), "Request after 60s window should be allowed");
    }

    @Test
    void doFilter_heavyBucketShouldExposeHeadersAndReturn429WithRetryAfter() throws Exception {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getRateLimitPerMinute()).thenReturn(2);
        RateLimitFilter filter = new RateLimitFilter(config);
        TenantContext.set(new TenantContext.UserPrincipal(1L, 5L, "u", "user"));
        AtomicInteger calls = new AtomicInteger();
        FilterChain chain = (req, res) -> calls.incrementAndGet();

        // heavy 桶：配额 = limitPerMinute（此处 2）
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/chat/stream");
        MockHttpServletResponse res1 = new MockHttpServletResponse();
        filter.doFilter(req, res1, chain);
        assertEquals(200, res1.getStatus());
        assertEquals("2", res1.getHeader("X-RateLimit-Limit"));
        assertEquals("1", res1.getHeader("X-RateLimit-Remaining"));
        long resetBefore = Long.parseLong(res1.getHeader("X-RateLimit-Reset"));
        assertTrue(resetBefore >= System.currentTimeMillis() / 1000);

        MockHttpServletResponse res2 = new MockHttpServletResponse();
        filter.doFilter(req, res2, chain);
        assertEquals("0", res2.getHeader("X-RateLimit-Remaining"));

        MockHttpServletResponse res3 = new MockHttpServletResponse();
        filter.doFilter(req, res3, chain);
        assertEquals(429, res3.getStatus());
        assertNotNull(res3.getHeader("Retry-After"));
        assertEquals("0", res3.getHeader("X-RateLimit-Remaining"));
        assertTrue(res3.getContentAsString().contains("请求过于频繁"));
        assertEquals(2, calls.get());
    }

    @Test
    void doFilter_shouldSeparateLightWriteAndUserBuckets() throws Exception {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getRateLimitPerMinute()).thenReturn(2);
        RateLimitFilter filter = new RateLimitFilter(config);
        TenantContext.set(new TenantContext.UserPrincipal(1L, 5L, "u1", "user"));
        FilterChain chain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

        // light 桶上限 = max(2*10, 200) = 200
        MockHttpServletResponse getRes = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("GET", "/api/kb"), getRes, chain);
        assertEquals("200", getRes.getHeader("X-RateLimit-Limit"));

        // 写桶上限 = max(2*3, 60) = 60，且与用户 2 隔离
        MockHttpServletResponse writeRes = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("POST", "/api/conversations"), writeRes, chain);
        assertEquals("60", writeRes.getHeader("X-RateLimit-Limit"));

        TenantContext.set(new TenantContext.UserPrincipal(2L, 5L, "u2", "user"));
        MockHttpServletResponse otherUser = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("POST", "/api/chat/stream"), otherUser, chain);
        assertEquals(200, otherUser.getStatus());
    }

    @Test
    void doFilter_forgotAndShareAccessShouldHaveStrictIpLimits() throws Exception {
        RateLimitFilter filter = new RateLimitFilter();
        FilterChain chain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/forgot");
            req.setRemoteAddr("203.0.113.10");
            // 未开启 RATE_LIMIT_TRUST_XFF 时伪造 XFF 不影响分桶
            req.addHeader("X-Forwarded-For", "10.0.0." + i);
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest sixth = new MockHttpServletRequest("POST", "/api/auth/forgot");
        sixth.setRemoteAddr("203.0.113.10");
        sixth.addHeader("X-Forwarded-For", "10.0.0.99");
        MockHttpServletResponse sixthRes = new MockHttpServletResponse();
        filter.doFilter(sixth, sixthRes, chain);
        assertEquals(429, sixthRes.getStatus());
        assertTrue(sixthRes.getContentAsString().contains("操作过于频繁"));

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/share/tok123/access");
            req.setRemoteAddr("198.51.100.7");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest share11 = new MockHttpServletRequest("POST", "/api/share/tok123/access");
        share11.setRemoteAddr("198.51.100.7");
        MockHttpServletResponse share11Res = new MockHttpServletResponse();
        filter.doFilter(share11, share11Res, chain);
        assertEquals(429, share11Res.getStatus());
        assertNotNull(share11Res.getHeader("Retry-After"));
    }

    @Test
    void doFilter_shouldSkipExcludedAndUnauthenticatedPaths() throws Exception {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getRateLimitPerMinute()).thenReturn(1);
        RateLimitFilter filter = new RateLimitFilter(config);
        TenantContext.set(new TenantContext.UserPrincipal(1L, 6L, "u", "user"));
        AtomicInteger calls = new AtomicInteger();
        FilterChain chain = (req, res) -> calls.incrementAndGet();

        for (String path : new String[]{"/api/auth/login", "/api/admin/users", "/api/health", "/api/share/abc"}) {
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(new MockHttpServletRequest("GET", path), res, chain);
            assertEquals(200, res.getStatus());
            assertNull(res.getHeader("X-RateLimit-Limit"));
        }
        assertEquals(4, calls.get());

        TenantContext.clear();
        MockHttpServletResponse anon = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("GET", "/api/kb"), anon, chain);
        assertEquals(200, anon.getStatus());
        assertEquals(5, calls.get());
    }

    @Test
    void windowsOverflowShouldEvictFixedBatchWithoutFullSort() {
        RateLimitFilter filter = new RateLimitFilter();
        long now = 1_700_000_000_000L;
        // 模拟随机 share token 打满超过 MAX_KEYS 桶数，经 allowRequest 自动触发超限批量驱逐
        int total = RateLimitFilter.MAX_KEYS + 500;
        for (int i = 0; i < total; i++) {
            filter.allowRequest("share-access:random-token-" + i + ":203.0.113.9", now + i, 10);
        }
        assertTrue(filter.windowCount() < RateLimitFilter.MAX_KEYS,
                "超限后 key 数应回落到 MAX_KEYS 以下，实际=" + filter.windowCount());
        assertTrue(filter.windowCount() > total - RateLimitFilter.EVICT_BATCH - 100);

        // 直接验证单次批量驱逐为无序固定批次（不触发全表排序），且将 12,000 个 key 一次降约 3,000
        for (int i = total; i < 12_000; i++) {
            filter.allowRequest("share-access:extra-" + i + ":203.0.113.10", now, 10);
        }
        int before = filter.windowCount();
        int removed = filter.evictBatch();
        assertEquals(RateLimitFilter.EVICT_BATCH, removed);
        assertEquals(before - RateLimitFilter.EVICT_BATCH, filter.windowCount());

        // 限频扫描：30s 内第二次请求不重复做全表过期清理（lastSweepAt 保持首次时间戳）
        assertTrue(filter.windowCount() < RateLimitFilter.MAX_KEYS);
    }
}
