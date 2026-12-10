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
        try {
            TenantContext.UserPrincipal principal = TenantContext.get();
            Long tenantId = principal != null ? principal.getTenantId() : 0L;
            Long actorId = principal != null ? principal.getUserId() : null;
            String actorName = principal != null ? principal.getUsername() : "system";
            jdbcTemplate.update(
                    "INSERT INTO audit_log (tenant_id, actor_id, actor_name, action, target_type, target_id, detail) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    tenantId, actorId, actorName, action, targetType,
                    targetId != null ? String.valueOf(targetId) : null, detail);
        } catch (Exception e) {
            log.warn("Failed to write audit log action={}: {}", action, e.getMessage());
        }
    }
}
