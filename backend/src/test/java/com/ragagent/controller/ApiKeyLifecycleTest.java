package com.ragagent.controller;

import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.auth.ApiKey;
import com.ragagent.auth.ApiKeyMapper;
import com.ragagent.common.BizException;
import com.ragagent.common.GlobalExceptionHandler;
import com.ragagent.observability.AuditService;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * MF-6：API Key 更新生命周期（名称/scopes/expiresAt/monthlyQuota）、防复活与租户隔离。
 */
class ApiKeyLifecycleTest {

    private final ApiKeyMapper apiKeyMapper = mock(ApiKeyMapper.class);
    private final ObjectMapper objectMapper = new ObjectMapper();

    private ApiKeyController newController() {
        ApiKeyController c = new ApiKeyController(apiKeyMapper);
        ReflectionTestUtils.setField(c, "auditService", mock(AuditService.class));
        return c;
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private void loginAs(long userId, long tenantId, String tenantRole) {
        TenantContext.set(new TenantContext.UserPrincipal(userId, tenantId, "u" + userId, "user", tenantRole));
    }

    private ApiKey sampleKey() {
        ApiKey k = new ApiKey();
        k.setId(5L);
        k.setTenantId(10L);
        k.setUserId(1L);
        k.setName("old-name");
        k.setKeyPrefix("nxr_12345678");
        k.setRevoked(false);
        k.setScopes("kb:read");
        k.setExpiresAt(LocalDateTime.of(2027, 1, 1, 0, 0));
        k.setCallCount(42L);
        k.setMonthlyQuota(100);
        k.setMonthlyUsed(3);
        k.setCreatedAt(LocalDateTime.of(2026, 12, 1, 8, 0));
        return k;
    }

    @Test
    @SuppressWarnings("unchecked")
    void updateShouldModifyProvidedFieldsAndKeepOmittedExpiry() {
        loginAs(1L, 10L, "OWNER");
        ApiKey k = sampleKey();
        when(apiKeyMapper.selectById(5L)).thenReturn(k);

        ApiKeyController.UpdateKeyReq req = new ApiKeyController.UpdateKeyReq();
        req.setName("  新名称  ");
        req.setScopes(List.of("kb:read", "chat:stream"));
        // expiresAt 不传（Java null）表示不修改
        JsonNode quotaNode = objectMapper.getNodeFactory().numberNode(500);
        req.setMonthlyQuota(quotaNode);

        var resp = newController().update(5L, req);
        ApiKeyController.ApiKeyItem item = resp.getData();
        assertEquals("新名称", item.getName());
        assertEquals(List.of("kb:read", "chat:stream"), item.getScopes());
        assertEquals("2027-01-01T00:00", item.getExpiresAt(), "未传 expiresAt 不应清掉原有效期");
        assertEquals(500, item.getMonthlyQuota());
        assertEquals(42L, item.getCallCount());
        assertEquals("2026-12-01T08:00", item.getCreatedAt());
        assertFalse(item.getRevoked());

        ArgumentCaptor<UpdateWrapper<ApiKey>> captor = ArgumentCaptor.forClass(UpdateWrapper.class);
        verify(apiKeyMapper).update(isNull(), captor.capture());
        String sqlSet = captor.getValue().getSqlSet();
        assertTrue(sqlSet.contains("name"));
        assertTrue(sqlSet.contains("scopes"));
        assertTrue(sqlSet.contains("monthly_quota"));
        assertFalse(sqlSet.contains("expires_at"), "未传 expiresAt 时 SQL SET 不应包含 expires_at");
    }

    @Test
    void explicitNullOrBlankExpiresAtShouldClearToPermanentAndOffsetIsoShouldConvertToUtc() {
        loginAs(1L, 10L, "OWNER");
        ApiKey k = sampleKey();
        when(apiKeyMapper.selectById(5L)).thenReturn(k);

        ApiKeyController.UpdateKeyReq clear = new ApiKeyController.UpdateKeyReq();
        clear.setExpiresAt(objectMapper.getNodeFactory().nullNode());
        assertNull(newController().update(5L, clear).getData().getExpiresAt());
        assertNull(k.getExpiresAt());

        k.setExpiresAt(LocalDateTime.of(2027, 1, 1, 0, 0));
        ApiKeyController.UpdateKeyReq blank = new ApiKeyController.UpdateKeyReq();
        blank.setExpiresAt(objectMapper.getNodeFactory().textNode("   "));
        assertNull(newController().update(5L, blank).getData().getExpiresAt());

        ApiKeyController.UpdateKeyReq offsetIso = new ApiKeyController.UpdateKeyReq();
        offsetIso.setExpiresAt(objectMapper.getNodeFactory().textNode("2099-06-01T20:30:00+08:00"));
        assertEquals("2099-06-01T12:30", newController().update(5L, offsetIso).getData().getExpiresAt());

        ApiKeyController.UpdateKeyReq zIso = new ApiKeyController.UpdateKeyReq();
        zIso.setExpiresAt(objectMapper.getNodeFactory().textNode("2099-06-02T01:02:03Z"));
        assertEquals("2099-06-02T01:02:03", newController().update(5L, zIso).getData().getExpiresAt());

        ApiKeyController.UpdateKeyReq noTz = new ApiKeyController.UpdateKeyReq();
        noTz.setExpiresAt(objectMapper.getNodeFactory().textNode("2099-06-03T04:05:06"));
        assertEquals("2099-06-03T04:05:06", newController().update(5L, noTz).getData().getExpiresAt());
    }

    @Test
    void invalidUpdateInputsAndRevokedOrForeignKeysShouldBeRejected() {
        loginAs(1L, 10L, "MEMBER");
        ApiKey k = sampleKey();
        when(apiKeyMapper.selectById(5L)).thenReturn(k);

        ApiKeyController.UpdateKeyReq badScope = new ApiKeyController.UpdateKeyReq();
        badScope.setScopes(List.of("kb:admin"));
        assertEquals(400, assertThrows(BizException.class, () -> newController().update(5L, badScope)).getCode());

        ApiKeyController.UpdateKeyReq pastExpiry = new ApiKeyController.UpdateKeyReq();
        pastExpiry.setExpiresAt(objectMapper.getNodeFactory().textNode("2020-01-01T00:00:00Z"));
        assertEquals(400, assertThrows(BizException.class, () -> newController().update(5L, pastExpiry)).getCode());

        ApiKeyController.UpdateKeyReq badQuota = new ApiKeyController.UpdateKeyReq();
        badQuota.setMonthlyQuota(objectMapper.getNodeFactory().textNode("100"));
        assertEquals(400, assertThrows(BizException.class, () -> newController().update(5L, badQuota)).getCode());

        ApiKeyController.UpdateKeyReq longName = new ApiKeyController.UpdateKeyReq();
        longName.setName("a".repeat(129));
        assertEquals(400, assertThrows(BizException.class, () -> newController().update(5L, longName)).getCode());

        // 吊销后不可 PUT 复活或修改
        k.setRevoked(true);
        ApiKeyController.UpdateKeyReq rename = new ApiKeyController.UpdateKeyReq();
        rename.setName("revived");
        BizException ex = assertThrows(BizException.class, () -> newController().update(5L, rename));
        assertEquals(400, ex.getCode());
        assertTrue(ex.getMessage().contains("已吊销"));
        assertEquals(Boolean.TRUE, k.getRevoked(), "已吊销状态不可被修改");
        verify(apiKeyMapper, never()).update(any(), any(UpdateWrapper.class));

        // 跨用户/跨租户不可见
        k.setRevoked(false);
        loginAs(2L, 10L, "OWNER");
        assertEquals(404, assertThrows(BizException.class, () -> newController().update(5L, rename)).getCode());
        loginAs(1L, 999L, "OWNER");
        assertEquals(404, assertThrows(BizException.class, () -> newController().update(5L, rename)).getCode());
    }

    @Test
    void putEndpointViaHttpShouldSupportNullClearAndJsonShape() throws Exception {
        loginAs(1L, 10L, "OWNER");
        ApiKey k = sampleKey();
        when(apiKeyMapper.selectById(5L)).thenReturn(k);

        MockMvc mvc = MockMvcBuilders.standaloneSetup(newController())
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(put("/api/keys/5")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"prod-key\",\"expiresAt\":null,\"monthlyQuota\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(5))
                .andExpect(jsonPath("$.data.name").value("prod-key"))
                .andExpect(jsonPath("$.data.expiresAt").doesNotExist())
                .andExpect(jsonPath("$.data.monthlyQuota").doesNotExist())
                .andExpect(jsonPath("$.data.callCount").value(42))
                .andExpect(jsonPath("$.data.revoked").value(false));
    }
}
