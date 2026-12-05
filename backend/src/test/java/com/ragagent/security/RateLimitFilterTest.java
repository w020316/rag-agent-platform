package com.ragagent.security;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class RateLimitFilterTest {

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
}
