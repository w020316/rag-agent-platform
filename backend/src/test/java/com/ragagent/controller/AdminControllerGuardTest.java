package com.ragagent.controller;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.common.BizException;
import com.ragagent.config.RuntimeConfigService;
import com.ragagent.observability.AuditService;
import com.ragagent.observability.MetricsService;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class AdminControllerGuardTest {

    private final SysUserMapper userMapper = mock(SysUserMapper.class);
    private final JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
    private final AuditService auditService = mock(AuditService.class);
    private final AdminController controller = new AdminController(userMapper, jdbcTemplate,
            mock(PasswordEncoder.class), auditService, mock(MetricsService.class), mock(RuntimeConfigService.class));

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    @Test
    void singleAndBatchDisableShouldProtectTenantOwner() {
        TenantContext.set(new TenantContext.UserPrincipal(1L, 0L, "admin", "admin", "OWNER"));
        SysUser ownerTarget = new SysUser();
        ownerTarget.setId(2L);
        ownerTarget.setUsername("teamOwner");
        ownerTarget.setTenantId(2L);
        ownerTarget.setTenantRole("OWNER");
        ownerTarget.setRole("user");
        when(userMapper.selectById(2L)).thenReturn(ownerTarget);

        AdminController.ToggleStatusReq req = new AdminController.ToggleStatusReq();
        req.setDisabled(true);
        BizException ex = assertThrows(BizException.class, () -> controller.updateStatus(2L, req));
        assertEquals(400, ex.getCode());

        AdminController.BatchUserReq batch = new AdminController.BatchUserReq();
        batch.setAction("disable");
        batch.setIds(List.of(2L));
        Map<String, Object> data = controller.batchUsers(batch).getData();
        assertEquals(0, data.get("affected"));
        assertEquals(1, ((List<?>) data.get("skipped")).size());
        verify(userMapper, never()).updateById(any(SysUser.class));
    }

    @Test
    void nonGlobalAdminCannotAccessAdminEndpoints() {
        TenantContext.set(new TenantContext.UserPrincipal(3L, 3L, "tenantAdmin", "user", "ADMIN"));
        assertEquals(403, assertThrows(BizException.class, controller::opsStatus).getCode());
    }
}
