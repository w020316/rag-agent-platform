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
    void doFilter_shouldExposeHeadersAndReturn429WithRetryAfter() throws Exception {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getRateLimitPerMinute()).thenReturn(2);
        RateLimitFilter filter = new RateLimitFilter(config);
        TenantContext.set(new TenantContext.UserPrincipal(1L, 5L, "u", "user"));
        AtomicInteger calls = new AtomicInteger();
        FilterChain chain = (req, res) -> calls.incrementAndGet();

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/kb");
        MockHttpServletResponse res1 = new MockHttpServletResponse();
        filter.doFilter(req, res1, chain);
        assertEquals(200, res1.getStatus());
        assertEquals("2", res1.getHeader("X-RateLimit-Limit"));
        assertEquals("1", res1.getHeader("X-RateLimit-Remaining"));
        assertNotNull(res1.getHeader("X-RateLimit-Reset"));

        MockHttpServletResponse res2 = new MockHttpServletResponse();
        filter.doFilter(req, res2, chain);
        assertEquals("0", res2.getHeader("X-RateLimit-Remaining"));

        MockHttpServletResponse res3 = new MockHttpServletResponse();
        filter.doFilter(req, res3, chain);
        assertEquals(429, res3.getStatus());
        assertNotNull(res3.getHeader("Retry-After"));
        assertTrue(res3.getContentAsString().contains("请求过于频繁"));
        assertEquals(2, calls.get());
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
}
