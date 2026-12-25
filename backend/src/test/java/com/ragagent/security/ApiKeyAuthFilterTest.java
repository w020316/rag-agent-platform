package com.ragagent.security;

import com.ragagent.auth.ApiKey;
import com.ragagent.auth.ApiKeyMapper;
import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ApiKeyAuthFilterTest {

    private final ApiKeyMapper apiKeyMapper = mock(ApiKeyMapper.class);
    private final SysUserMapper userMapper = mock(SysUserMapper.class);
    private final ApiKeyAuthFilter filter = new ApiKeyAuthFilter(apiKeyMapper, userMapper);

    @AfterEach
    void tearDown() {
        TenantContext.clear();
        SecurityContextHolder.clearContext();
    }

    private SysUser owner(long id, long tenantId) {
        SysUser u = new SysUser();
        u.setId(id);
        u.setTenantId(tenantId);
        u.setUsername("key-owner");
        u.setRole("user");
        u.setTenantRole("OWNER");
        u.setDisabled(false);
        return u;
    }

    private ApiKey key(String rawKey, String scopes) {
        ApiKey k = new ApiKey();
        k.setId(9L);
        k.setUserId(11L);
        k.setTenantId(22L);
        k.setKeyHash(ApiKeyAuthFilter.sha256(rawKey));
        k.setRevoked(false);
        k.setScopes(scopes);
        k.setExpiresAt(LocalDateTime.now().plusDays(1));
        return k;
    }

    private void stubValid(ApiKey key, SysUser user) {
        when(apiKeyMapper.selectOne(any())).thenReturn(key);
        when(userMapper.selectById(key.getUserId())).thenReturn(user);
    }

    @Test
    void scopesParsingAndValidationShouldFollowWhitelistRules() {
        assertEquals(Set.of("kb:read", "kb:search", "chat:stream"), ApiKeyAuthFilter.parseScopes(null));
        assertEquals(Set.of("kb:read"), ApiKeyAuthFilter.parseScopes(" kb:read , admin "));
        assertEquals(Set.of("kb:read", "chat:stream"), ApiKeyAuthFilter.validateAndNormalizeScopes(List.of("kb:read", "chat:stream")));
        assertEquals(Set.of("kb:read", "kb:search", "chat:stream"), ApiKeyAuthFilter.validateAndNormalizeScopes(null));

        assertThrows(IllegalArgumentException.class, () -> ApiKeyAuthFilter.validateAndNormalizeScopes(List.of()));
        assertThrows(IllegalArgumentException.class, () -> ApiKeyAuthFilter.validateAndNormalizeScopes("   "));
        assertThrows(IllegalArgumentException.class, () -> ApiKeyAuthFilter.validateAndNormalizeScopes(List.of("kb:admin")));
        assertThrows(IllegalArgumentException.class, () -> ApiKeyAuthFilter.validateAndNormalizeScopes(""));
    }

    @Test
    void exactRouteWhitelistShouldDefaultDenyNonWhitelistedEndpoints() {
        Set<String> all = Set.of("kb:read", "kb:search", "chat:stream");
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kb", all));
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kbs", all));
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kb/12/documents", Set.of("kb:read")));
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kbs/12/documents/3/chunks", Set.of("kb:read")));
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kb/12/documents/3/file", Set.of("kb:read")));
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("POST", "/api/kb/12/search-debug", Set.of("kb:search")));
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("POST", "/api/kbs/12/search-debug", Set.of("kb:search")));
        assertTrue(ApiKeyAuthFilter.isAllowedRoute("POST", "/api/chat/stream", Set.of("chat:stream")));

        // 错误方法 / 缺少对应 scope / 明确不对 Key 开放的路径全部拒绝
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/chat/stream", Set.of("chat:stream")));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("POST", "/api/chat/stream", Set.of("kb:read")));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("POST", "/api/kb/12/search-debug", Set.of("kb:read")));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kb/12", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kb/12/deletion-impact", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/kb/12/uploads/resume", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/auth/me", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("POST", "/api/auth/login", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("DELETE", "/api/auth/account", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/keys", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/admin/stats", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/tenant/members", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/traces", all));
        assertFalse(ApiKeyAuthFilter.isAllowedRoute("GET", "/api/evaluations", all));
    }

    @Test
    void validKeyShouldSetPrincipalAndSkipJwtOverwriteAttribute() throws Exception {
        String raw = "nxr_test_valid_key";
        stubValid(key(raw, "kb:read"), owner(11L, 22L));
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/kb");
        req.addHeader("X-API-Key", raw);
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean called = new AtomicBoolean(false);
        AtomicReference<TenantContext.UserPrincipal> insidePrincipal = new AtomicReference<>();

        FilterChain chain = (r, s) -> {
            called.set(true);
            insidePrincipal.set(TenantContext.get());
            assertEquals("api_key", ((jakarta.servlet.http.HttpServletRequest) r).getAttribute("nexusrag.auth.type"));
            assertTrue(ApiKeyAuthFilter.isApiKeyAuth((jakarta.servlet.http.HttpServletRequest) r));
            assertTrue(SecurityContextHolder.getContext().getAuthentication().getAuthorities().stream()
                    .anyMatch(a -> "AUTH_API_KEY".equals(a.getAuthority())));
        };
        filter.doFilter(req, res, chain);

        assertEquals(200, res.getStatus());
        assertTrue(called.get());
        assertEquals(11L, insidePrincipal.get().getUserId());
        assertEquals(22L, insidePrincipal.get().getTenantId());
        assertEquals("OWNER", insidePrincipal.get().getTenantRole());
        assertNull(TenantContext.get());
        verify(apiKeyMapper).updateById(any(ApiKey.class));

        // 链内模拟已认证的 API Key，JwtAuthFilter 必须直接放行不覆盖
        MockHttpServletRequest alreadyApiKey = new MockHttpServletRequest("GET", "/api/kb");
        alreadyApiKey.setAttribute("nexusrag.apiKey.authenticated", Boolean.TRUE);
        alreadyApiKey.addHeader("Authorization", "Bearer expired-or-other-cookie-token");
        JwtTokenProvider jwt = mock(JwtTokenProvider.class);
        JwtAuthFilter jwtFilter = new JwtAuthFilter(jwt, userMapper, mock(org.springframework.jdbc.core.JdbcTemplate.class));
        AtomicBoolean jwtPassed = new AtomicBoolean(false);
        jwtFilter.doFilter(alreadyApiKey, new MockHttpServletResponse(), (q, s) -> jwtPassed.set(true));
        assertTrue(jwtPassed.get());
        verifyNoInteractions(jwt);
    }

    @Test
    void lastUsedAtShouldBeThrottledWithin60Seconds() throws Exception {
        String raw = "nxr_test_throttle";
        ApiKey k = key(raw, "kb:read");
        k.setLastUsedAt(LocalDateTime.now().minusSeconds(20));
        stubValid(k, owner(11L, 22L));
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/kb");
        req.addHeader("X-API-Key", raw);
        filter.doFilter(req, new MockHttpServletResponse(), (q, s) -> { });
        verify(apiKeyMapper, never()).updateById(any(ApiKey.class));
    }

    @Test
    void expiredDisabledTenantMismatchAndRevokedKeysShouldFail401() throws Exception {
        String raw = "nxr_test_bad";

        ApiKey expired = key(raw, "kb:read");
        expired.setExpiresAt(LocalDateTime.now().minusMinutes(1));
        stubValid(expired, owner(11L, 22L));
        assertEquals(401, runWithKey(raw, "GET", "/api/kb").getStatus());

        ApiKey valid = key(raw, "kb:read");
        SysUser disabledUser = owner(11L, 22L);
        disabledUser.setDisabled(true);
        stubValid(valid, disabledUser);
        assertEquals(401, runWithKey(raw, "GET", "/api/kb").getStatus());

        SysUser movedUser = owner(11L, 99L);
        stubValid(valid, movedUser);
        assertEquals(401, runWithKey(raw, "GET", "/api/kb").getStatus());

        when(apiKeyMapper.selectOne(any())).thenReturn(null);
        assertEquals(401, runWithKey(raw, "GET", "/api/kb").getStatus());
    }

    @Test
    void insufficientScopeOrForbiddenAuthRouteShouldFail403EvenIfPermitAll() throws Exception {
        String raw = "nxr_test_scope";
        ApiKey k = key(raw, "kb:read");
        stubValid(k, owner(11L, 22L));

        assertEquals(403, runWithKey(raw, "POST", "/api/chat/stream").getStatus());
        assertEquals(403, runWithKey(raw, "GET", "/api/auth/me").getStatus());
        assertEquals(403, runWithKey(raw, "POST", "/api/auth/login").getStatus());
        assertEquals(403, runWithKey(raw, "DELETE", "/api/keys/9").getStatus());
        assertEquals(403, runWithKey(raw, "GET", "/api/admin/ops-status").getStatus());
        verify(apiKeyMapper, never()).updateById(any(ApiKey.class));
    }

    @Test
    void optionsPreflightAndBearerJwtChannelShouldBypassApiKeyLookup() throws Exception {
        MockHttpServletRequest options = new MockHttpServletRequest("OPTIONS", "/api/kb");
        options.addHeader("X-API-Key", "nxr_any");
        AtomicBoolean optCalled = new AtomicBoolean(false);
        filter.doFilter(options, new MockHttpServletResponse(), (q, s) -> optCalled.set(true));
        assertTrue(optCalled.get());

        MockHttpServletRequest jwtReq = new MockHttpServletRequest("GET", "/api/kb");
        jwtReq.addHeader("X-API-Key", "nxr_any");
        jwtReq.addHeader("Authorization", "Bearer some-jwt");
        AtomicBoolean jwtCalled = new AtomicBoolean(false);
        filter.doFilter(jwtReq, new MockHttpServletResponse(), (q, s) -> jwtCalled.set(true));
        assertTrue(jwtCalled.get());
        verify(apiKeyMapper, never()).selectOne(any());
    }

    private MockHttpServletResponse runWithKey(String raw, String method, String path) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest(method, path);
        req.addHeader("X-API-Key", raw);
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, (q, s) -> ((MockHttpServletResponse) s).setStatus(200));
        return res;
    }
}
