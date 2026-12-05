package com.ragagent.security;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class JwtTokenProviderTest {

    @Test
    void generateAndParseToken_shouldPreserveClaims() {
        JwtTokenProvider provider = new JwtTokenProvider(
                "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
                3600_000L
        );
        String token = provider.generateToken(42L, 7L, "alice");
        TenantContext.UserPrincipal principal = provider.parseToken(token);

        assertEquals(42L, principal.getUserId());
        assertEquals(7L, principal.getTenantId());
        assertEquals("alice", principal.getUsername());
    }
}
