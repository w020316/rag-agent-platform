package com.ragagent.controller;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.common.BizException;
import com.ragagent.observability.AuditService;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.beans.factory.ObjectProvider;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * MF-5：成员档案（department/note）维护与邀请历史接口。
 */
class TenantProfileAndInviteTest {

    private final SysUserMapper userMapper = mock(SysUserMapper.class);
    private final JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
    private final AuditService auditService = mock(AuditService.class);

    private TenantController controller() {
        ObjectProvider<JavaMailSender> mailProvider = mock(ObjectProvider.class);
        return new TenantController(userMapper, jdbcTemplate, auditService, mailProvider,
                mock(PasswordEncoder.class));
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private SysUser member(long id, long tenantId, String tenantRole) {
        SysUser u = new SysUser();
        u.setId(id);
        u.setTenantId(tenantId);
        u.setUsername("member" + id);
        u.setRole("user");
        u.setTenantRole(tenantRole);
        u.setDepartment("OldDept");
        u.setNote("old-note");
        return u;
    }

    @Test
    void managerCanUpdateAndExplicitNullClearsDepartmentAndNote() {
        TenantContext.set(new TenantContext.UserPrincipal(1L, 10L, "owner", "user", "OWNER"));
        SysUser target = member(2L, 10L, "MEMBER");
        when(userMapper.selectById(2L)).thenReturn(target);

        TenantController.UpdateMemberProfileReq req = new TenantController.UpdateMemberProfileReq();
        com.fasterxml.jackson.databind.ObjectMapper om = new com.fasterxml.jackson.databind.ObjectMapper();
        req.setDepartment(om.createObjectNode().textNode("研发中心"));
        req.setNote(om.getNodeFactory().nullNode());

        var resp = controller().updateMemberProfile(2L, req);
        assertEquals("研发中心", resp.getData().get("department"));
        assertNull(resp.getData().get("note"));
        assertEquals("MEMBER", resp.getData().get("tenantRole"));
        verify(jdbcTemplate).update(contains("UPDATE sys_user SET department = ?, note = ?"),
                eq("研发中心"), isNull(), eq(2L), eq(10L));
    }

    @Test
    void memberCannotEditOthersProfileAndCrossTenantRejected() {
        TenantContext.set(new TenantContext.UserPrincipal(3L, 10L, "member3", "user", "MEMBER"));
        when(userMapper.selectById(2L)).thenReturn(member(2L, 10L, "MEMBER"));
        assertEquals(403, assertThrows(BizException.class,
                () -> controller().updateMemberProfile(2L, new TenantController.UpdateMemberProfileReq())).getCode());

        TenantContext.set(new TenantContext.UserPrincipal(1L, 10L, "owner", "user", "OWNER"));
        when(userMapper.selectById(99L)).thenReturn(member(99L, 99L, "MEMBER"));
        assertEquals(404, assertThrows(BizException.class,
                () -> controller().updateMemberProfile(99L, new TenantController.UpdateMemberProfileReq())).getCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void revokeInviteUsesSoftRevokeAndHistoryIsTenantScoped() {
        TenantContext.set(new TenantContext.UserPrincipal(1L, 10L, "owner", "user", "OWNER"));
        when(jdbcTemplate.update(contains("UPDATE tenant_invite SET revoked = TRUE"), eq(5L), eq(10L)))
                .thenReturn(1);
        assertEquals(200, controller().revokeInvite(5L).getCode());
        verify(jdbcTemplate, never()).update(startsWith("DELETE FROM tenant_invite WHERE id"), any(Object[].class));

        List<Map<String, Object>> expected = List.of(Map.of("id", 5L, "status", "REVOKED"));
        when(jdbcTemplate.query(contains("FROM tenant_invite WHERE tenant_id = ?"), any(RowMapper.class), eq(10L), eq(200)))
                .thenReturn(expected);
        var history = controller().inviteHistory(null).getData();
        assertEquals("REVOKED", history.get(0).get("status"));
    }
}
