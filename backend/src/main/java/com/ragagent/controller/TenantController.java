package com.ragagent.controller;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.observability.AuditService;
import com.ragagent.security.TenantContext;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 团队协作（租户成员与邀请）：
 * OWNER / ADMIN 可管理成员与邀请；MEMBER 可正常使用；VIEWER 只读（由写保护过滤器拦截）。
 * 用户归属单一租户，通过邀请码注册时直接加入邀请方租户。
 */
@RestController
@RequestMapping("/api/tenant")
@RequiredArgsConstructor
public class TenantController {

    private final SysUserMapper userMapper;
    private final JdbcTemplate jdbcTemplate;
    private final AuditService auditService;

    private TenantContext.UserPrincipal requireManager() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null || !principal.isTenantManager()) {
            throw new BizException(403, "需要租户所有者或管理员权限");
        }
        return principal;
    }

    private TenantContext.UserPrincipal requireOwner() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null || !principal.isTenantOwner()) {
            throw new BizException(403, "需要租户所有者权限");
        }
        return principal;
    }

    /** 当前租户成员列表 */
    @GetMapping("/members")
    public ApiResponse<List<Map<String, Object>>> members() {
        Long tenantId = TenantContext.getTenantId();
        List<Map<String, Object>> members = jdbcTemplate.query(
                "SELECT id, username, email, role, tenant_role, disabled, created_at, last_login_at "
                        + "FROM sys_user WHERE tenant_id = ? ORDER BY id ASC",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("username", rs.getString("username"));
                    m.put("email", rs.getString("email"));
                    m.put("role", rs.getString("role"));
                    m.put("tenantRole", rs.getString("tenant_role"));
                    m.put("disabled", rs.getBoolean("disabled"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    m.put("lastLoginAt", rs.getTimestamp("last_login_at") != null
                            ? rs.getTimestamp("last_login_at").toLocalDateTime().toString() : null);
                    return m;
                }, tenantId);
        return ApiResponse.ok(members);
    }

    @Data
    public static class CreateInviteReq {
        /** 被邀请人加入后的租户角色：MEMBER / VIEWER / ADMIN */
        private String role = "MEMBER";
        /** 有效期（小时），默认 24，最大 168 */
        private Integer expiresInHours = 24;
    }

    /** 生成邀请码（仅所有者/管理员） */
    @PostMapping("/invites")
    public ApiResponse<Map<String, Object>> createInvite(@RequestBody(required = false) CreateInviteReq req) {
        TenantContext.UserPrincipal principal = requireManager();
        String role = req != null && req.getRole() != null ? req.getRole().trim().toUpperCase() : "MEMBER";
        if (!List.of("MEMBER", "VIEWER", "ADMIN").contains(role)) {
            throw new BizException(400, "邀请角色仅支持 MEMBER / VIEWER / ADMIN");
        }
        if ("ADMIN".equals(role) && !principal.isTenantOwner()) {
            throw new BizException(403, "只有租户所有者可以邀请管理员");
        }
        int hours = req != null && req.getExpiresInHours() != null
                ? Math.min(Math.max(req.getExpiresInHours(), 1), 168) : 24;
        String code = randomCode();
        Long id = jdbcTemplate.queryForObject(
                "INSERT INTO tenant_invite (tenant_id, code, role, created_by, expires_at) "
                        + "VALUES (?, ?, ?, ?, NOW() + (? || ' hours')::interval) RETURNING id",
                Long.class,
                TenantContext.getTenantId(), code, role, principal.getUserId(), String.valueOf(hours));
        auditService.log("TENANT_INVITE_CREATE", "TENANT_INVITE", id,
                "生成邀请码（角色 " + role + "，有效期 " + hours + " 小时）");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("code", code);
        data.put("role", role);
        data.put("expiresInHours", hours);
        return ApiResponse.ok(data);
    }

    /** 有效邀请码列表 */
    @GetMapping("/invites")
    public ApiResponse<List<Map<String, Object>>> invites() {
        requireManager();
        List<Map<String, Object>> invites = jdbcTemplate.query(
                "SELECT id, code, role, created_at, expires_at FROM tenant_invite "
                        + "WHERE tenant_id = ? AND used_by IS NULL AND expires_at > NOW() ORDER BY id DESC",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("code", rs.getString("code"));
                    m.put("role", rs.getString("role"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    m.put("expiresAt", rs.getTimestamp("expires_at") != null
                            ? rs.getTimestamp("expires_at").toLocalDateTime().toString() : null);
                    return m;
                }, TenantContext.getTenantId());
        return ApiResponse.ok(invites);
    }

    /** 撤销邀请码 */
    @DeleteMapping("/invites/{id}")
    public ApiResponse<Void> revokeInvite(@PathVariable Long id) {
        requireManager();
        int updated = jdbcTemplate.update(
                "DELETE FROM tenant_invite WHERE id = ? AND tenant_id = ?", id, TenantContext.getTenantId());
        if (updated == 0) {
            throw new BizException(404, "邀请不存在或无权限");
        }
        auditService.log("TENANT_INVITE_REVOKE", "TENANT_INVITE", id, "撤销邀请码");
        return ApiResponse.ok(null);
    }

    @Data
    public static class UpdateMemberRoleReq {
        private String tenantRole;
    }

    /** 调整成员租户角色（仅所有者） */
    @PatchMapping("/members/{id}/role")
    public ApiResponse<Map<String, Object>> updateMemberRole(@PathVariable Long id,
                                                             @RequestBody UpdateMemberRoleReq req) {
        TenantContext.UserPrincipal principal = requireOwner();
        String role = req != null && req.getTenantRole() != null
                ? req.getTenantRole().trim().toUpperCase() : "";
        if (!List.of("OWNER", "ADMIN", "MEMBER", "VIEWER").contains(role)) {
            throw new BizException(400, "角色仅支持 OWNER / ADMIN / MEMBER / VIEWER");
        }
        SysUser target = userMapper.selectById(id);
        if (target == null || !TenantContext.getTenantId().equals(target.getTenantId())) {
            throw new BizException(404, "成员不存在或不属于当前租户");
        }
        if (id.equals(principal.getUserId())) {
            throw new BizException(400, "不能修改自己的租户角色");
        }
        if ("OWNER".equalsIgnoreCase(target.getTenantRole()) && !"OWNER".equals(role)) {
            Long owners = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ? AND tenant_role = 'OWNER'",
                    Long.class, TenantContext.getTenantId());
            if (owners == null || owners <= 1) {
                throw new BizException(400, "至少需要保留一个租户所有者");
            }
        }
        SysUser update = new SysUser();
        update.setId(id);
        update.setTenantRole(role);
        userMapper.updateById(update);
        auditService.log("TENANT_MEMBER_ROLE", "USER", id,
                "成员「" + target.getUsername() + "」租户角色变更为 " + role);
        return ApiResponse.ok(Map.of("id", id, "tenantRole", role));
    }

    /** 移除成员（OWNER/ADMIN；不可移除所有者或自己） */
    @DeleteMapping("/members/{id}")
    public ApiResponse<Void> removeMember(@PathVariable Long id) {
        TenantContext.UserPrincipal principal = requireManager();
        if (id.equals(principal.getUserId())) {
            throw new BizException(400, "不能移除自己，如需退出请联系租户所有者");
        }
        SysUser target = userMapper.selectById(id);
        if (target == null || !TenantContext.getTenantId().equals(target.getTenantId())) {
            throw new BizException(404, "成员不存在或不属于当前租户");
        }
        if ("OWNER".equalsIgnoreCase(target.getTenantRole())) {
            throw new BizException(400, "不能移除租户所有者，请先转移所有权");
        }
        if ("ADMIN".equalsIgnoreCase(target.getTenantRole()) && !principal.isTenantOwner()) {
            throw new BizException(403, "只有租户所有者可以移除管理员");
        }
        // 移出团队：恢复为个人租户，避免产生无归属账号；团队数据保留在租户内
        SysUser update = new SysUser();
        update.setId(id);
        update.setTenantId(id);
        update.setTenantRole("OWNER");
        userMapper.updateById(update);
        auditService.log("TENANT_MEMBER_REMOVE", "USER", id,
                "将成员「" + target.getUsername() + "」移出团队");
        return ApiResponse.ok(null);
    }

    private String randomCode() {
        SecureRandom random = new SecureRandom();
        StringBuilder sb = new StringBuilder(12);
        for (int i = 0; i < 12; i++) {
            sb.append("0123456789abcdef".charAt(random.nextInt(16)));
        }
        return sb.toString();
    }
}
