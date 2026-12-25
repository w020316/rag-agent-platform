package com.ragagent.observability;

import com.ragagent.security.TenantContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 操作审计日志（运维治理）：
 * 记录管理员与租户管理者的关键操作（重置密码、启停账号、删除知识库等），
 * 用于事后追责与合规审计。写入失败不影响主流程。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AuditService {

    private final JdbcTemplate jdbcTemplate;

    public void log(String action, String targetType, Object targetId, String detail) {
        TenantContext.UserPrincipal principal = TenantContext.get();
        Long tenantId = principal != null ? principal.getTenantId() : 0L;
        Long actorId = principal != null ? principal.getUserId() : null;
        String actorName = principal != null ? principal.getUsername() : "system";
        logAs(tenantId, actorId, actorName, action, targetType, targetId, detail);
    }

    /** 显式指定操作者与租户上下文（用于登录失败、找回密码等 TenantContext 尚未建立的入口） */
    public void logAs(Long tenantId, Long actorId, String actorName, String action,
                      String targetType, Object targetId, String detail) {
        try {
            Long safeTenant = tenantId != null ? tenantId : 0L;
            String safeName = actorName == null || actorName.isBlank() ? "anonymous" : actorName;
            if (safeName.length() > 64) safeName = safeName.substring(0, 64);
            String safeDetail = detail;
            if (safeDetail != null && safeDetail.length() > 1500) safeDetail = safeDetail.substring(0, 1500);
            String targetStr = targetId != null ? String.valueOf(targetId) : null;
            if (targetStr != null && targetStr.length() > 64) targetStr = targetStr.substring(0, 64);
            jdbcTemplate.update(
                    "INSERT INTO audit_log (tenant_id, actor_id, actor_name, action, target_type, target_id, detail) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    safeTenant, actorId, safeName, action, targetType, targetStr, safeDetail);
        } catch (Exception e) {
            log.warn("Failed to write audit log action={}: {}", action, e.getMessage());
        }
    }
}
