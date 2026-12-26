package com.ragagent.security;

import com.ragagent.auth.ApiKey;
import com.ragagent.auth.ApiKeyMapper;
import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;

/**
 * MF-6：API Key 月度配额超限返回 429；P3-5：VIEWER 操作 API Key 的专属 403 文案。
 */
class ApiKeyQuotaAndViewerMessageTest {

    private final ApiKeyMapper apiKeyMapper = mock(ApiKeyMapper.class);
    private final SysUserMapper userMapper = mock(SysUserMapper.class);
    private final ApiKeyAuthFilter filter = new ApiKeyAuthFilter(apiKeyMapper, userMapper);

    @AfterEach
    void tearDown() {
        TenantContext.clear();
        SecurityContextHolder.clearContext();
    }

    private void stubKey(Integer quota, Integer used, String month) {
        String raw = "nxr_quota_key_123";
        ApiKey k = new ApiKey();
        k.setId(3L);
        k.setUserId(11L);
        k.setTenantId(22L);
        k.setKeyHash(ApiKeyAuthFilter.sha256(raw));
        k.setRevoked(false);
        k.setScopes("kb:read");
        k.setMonthlyQuota(quota);
        k.setMonthlyUsed(used);
        k.setQuotaMonth(month);
        when(apiKeyMapper.selectOne(any())).thenReturn(k);

        SysUser owner = new SysUser();
        owner.setId(11L);
        owner.setTenantId(22L);
        owner.setUsername("owner");
        owner.setRole("user");
        owner.setTenantRole("OWNER");
        owner.setDisabled(false);
        when(userMapper.selectById(11L)).thenReturn(owner);
    }

    private MockHttpServletResponse call() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/kb");
        req.addHeader("X-API-Key", "nxr_quota_key_123");
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, (q, s) -> ((MockHttpServletResponse) s).setStatus(200));
        return res;
    }

    @Test
    void monthlyQuotaExceededShouldReturn429WithRetryAfterAndNotRunChain() throws Exception {
        String thisMonth = YearMonth.now(ZoneOffset.UTC).toString();
        stubKey(50, 50, thisMonth);
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/kb");
        req.addHeader("X-API-Key", "nxr_quota_key_123");
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean called = new AtomicBoolean(false);
        filter.doFilter(req, res, (q, s) -> called.set(true));

        assertEquals(429, res.getStatus());
        assertFalse(called.get(), "超出月度配额后不应进入业务链");
        assertNotNull(res.getHeader("Retry-After"));
        assertTrue(Long.parseLong(res.getHeader("Retry-After")) > 0);
        assertTrue(res.getContentAsString().contains("配额"));
        verify(apiKeyMapper, never()).update(isNull(), any());
    }

    @Test
    void withinQuotaCrossMonthAndUnlimitedShouldPassAndCountCall() throws Exception {
        String thisMonth = YearMonth.now(ZoneOffset.UTC).toString();
        String lastMonth = YearMonth.now(ZoneOffset.UTC).minusMonths(1).toString();

        stubKey(50, 49, thisMonth);
        assertEquals(200, call().getStatus());
        verify(apiKeyMapper, times(1)).update(isNull(), any());

        clearInvocations(apiKeyMapper);
        stubKey(50, 50, lastMonth); // 跨月重置
        assertEquals(200, call().getStatus());
        verify(apiKeyMapper, times(1)).update(isNull(), any());

        clearInvocations(apiKeyMapper);
        stubKey(null, 99999, thisMonth); // null = 不限
        assertEquals(200, call().getStatus());
        verify(apiKeyMapper, times(1)).update(isNull(), any());
    }

    @Test
    void viewerApiKeyWritesShouldReturnDedicatedMessageNotKnowledgeBaseText() throws Exception {
        TenantContext.set(new TenantContext.UserPrincipal(2L, 1L, "viewer", "user", "VIEWER"));
        TenantWriteGuardFilter guard = new TenantWriteGuardFilter();
        String[] cases = {
                "POST|/api/keys",
                "PUT|/api/keys/5",
                "DELETE|/api/keys/5",
                "DELETE|/api/keys/5/purge"
        };
        for (String c : cases) {
            String[] parts = c.split("\\|");
            MockHttpServletRequest req = new MockHttpServletRequest(parts[0], parts[1]);
            MockHttpServletResponse res = new MockHttpServletResponse();
            guard.doFilter(req, res, (q, s) -> fail("VIEWER API Key 写请求必须被拦截"));
            assertEquals(403, res.getStatus());
            assertEquals("{\"code\":403,\"message\":\"只读成员（VIEWER）不能创建、吊销或删除 API Key\"}",
                    res.getContentAsString());
        }
    }
}
