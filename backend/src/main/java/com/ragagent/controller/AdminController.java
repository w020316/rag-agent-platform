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
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 管理员控制台（缺失功能 M-1）：用户管理、全局用量统计、重置用户密码。
 * 仅 role=admin 的账号可访问，其余请求一律 403。
 */
@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class AdminController {

    private final SysUserMapper userMapper;
    private final JdbcTemplate jdbcTemplate;
    private final PasswordEncoder passwordEncoder;
    private final AuditService auditService;

    private void requireAdmin() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null || !principal.isAdmin()) {
            throw new BizException(403, "需要管理员权限");
        }
    }

    /**
     * 用户列表（P1-N2）：支持关键字搜索（用户名/邮箱）、角色筛选、服务端分页，
     * 并补充创建时间与最后登录时间，避免用户量增大后无法运维。
     */
    @GetMapping("/users")
    public ApiResponse<Map<String, Object>> users(@RequestParam(required = false) String q,
                                                  @RequestParam(required = false) String role,
                                                  @RequestParam(required = false) Integer page,
                                                  @RequestParam(required = false) Integer size) {
        requireAdmin();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 100);
        String keyword = q != null ? q.trim() : "";
        String roleFilter = role != null ? role.trim() : "";

        com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SysUser> wrapper =
                new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<>();
        if (!keyword.isEmpty()) {
            wrapper.and(w -> w.like(SysUser::getUsername, keyword).or().like(SysUser::getEmail, keyword));
        }
        if (!roleFilter.isEmpty()) {
            wrapper.eq(SysUser::getRole, roleFilter);
        }
        Long total = userMapper.selectCount(wrapper);
        wrapper.orderByAsc(SysUser::getId)
                .last("LIMIT " + pageSize + " OFFSET " + ((long) (currentPage - 1) * pageSize));
        List<Map<String, Object>> items = userMapper.selectList(wrapper).stream().map(u -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", u.getId());
            m.put("username", u.getUsername());
            m.put("email", u.getEmail());
            m.put("role", u.getRole());
            m.put("tenantRole", u.getTenantRole());
            m.put("disabled", Boolean.TRUE.equals(u.getDisabled()));
            m.put("tenantId", u.getTenantId());
            m.put("lastLoginAt", u.getLastLoginAt() != null ? u.getLastLoginAt().toString() : null);
            m.put("createdAt", u.getCreatedAt());
            return m;
        }).toList();

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total != null ? total : 0L);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    /**
     * 全局用量统计（P1-N3）：累计指标 + 所选时间范围（7d/30d/all）内的新增指标，
     * 便于判断增长趋势；range 仅接受白名单值，避免 SQL 注入。
     */
    @GetMapping("/stats")
    public ApiResponse<Map<String, Object>> stats(@RequestParam(required = false) String range) {
        requireAdmin();
        String normalizedRange = range != null ? range.trim().toLowerCase() : "all";
        String interval = switch (normalizedRange) {
            case "7d" -> "7 days";
            case "30d" -> "30 days";
            default -> null;
        };
        String rangeLabel = switch (normalizedRange) {
            case "7d" -> "近 7 天";
            case "30d" -> "近 30 天";
            default -> "全部时间";
        };
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("userCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM sys_user", Long.class));
        stats.put("tenantCount", jdbcTemplate.queryForObject("SELECT COUNT(DISTINCT tenant_id) FROM sys_user", Long.class));
        stats.put("kbCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM knowledge_base", Long.class));
        stats.put("docCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_document", Long.class));
        stats.put("readyDocCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_document WHERE status = 'READY'", Long.class));
        stats.put("chunkCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_chunk", Long.class));
        stats.put("conversationCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM conversation", Long.class));
        stats.put("messageCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM message", Long.class));
        stats.put("traceCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM rag_trace", Long.class));
        stats.put("mcpToolCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM mcp_tool", Long.class));

        // 时间维度新增量：range=all 时与累计值一致
        stats.put("range", normalizedRange);
        stats.put("rangeLabel", rangeLabel);
        stats.put("generatedAt", java.time.LocalDateTime.now().toString());
        String where = interval != null ? " WHERE created_at >= NOW() - INTERVAL '" + interval + "'" : "";
        stats.put("rangeNewUserCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM sys_user" + where, Long.class));
        stats.put("rangeDocCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_document" + where, Long.class));
        stats.put("rangeConversationCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM conversation" + where, Long.class));
        stats.put("rangeMessageCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM message" + where, Long.class));
        stats.put("rangeTraceCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM rag_trace" + where, Long.class));
        return ApiResponse.ok(stats);
    }

    /** 用量趋势（运维治理）：按天返回近 N 天新增量，N 仅接受 7 / 30 */
    @GetMapping("/stats/trend")
    public ApiResponse<List<Map<String, Object>>> trend(@RequestParam(required = false) Integer days) {
        requireAdmin();
        int totalDays = days != null && days == 30 ? 30 : 7;
        List<Map<String, Object>> series = new java.util.ArrayList<>();
        java.time.LocalDate today = java.time.LocalDate.now();
        for (int i = totalDays - 1; i >= 0; i--) {
            java.time.LocalDate day = today.minusDays(i);
            String from = day + " 00:00:00";
            String to = day.plusDays(1) + " 00:00:00";
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("date", day.toString());
            row.put("users", countBetween("sys_user", from, to));
            row.put("docs", countBetween("kb_document", from, to));
            row.put("conversations", countBetween("conversation", from, to));
            row.put("messages", countBetween("message", from, to));
            row.put("traces", countBetween("rag_trace", from, to));
            series.add(row);
        }
        return ApiResponse.ok(series);
    }

    private Long countBetween(String table, String from, String to) {
        // 表名来自内部白名单常量，不接收外部输入
        return jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM " + table + " WHERE created_at >= ?::timestamp AND created_at < ?::timestamp",
                Long.class, from, to);
    }

    /** 审计日志列表（运维治理）：全局管理员可查看全部租户的操作记录 */
    @GetMapping("/audit-logs")
    public ApiResponse<Map<String, Object>> auditLogs(@RequestParam(required = false) String action,
                                                      @RequestParam(required = false) Integer page,
                                                      @RequestParam(required = false) Integer size) {
        requireAdmin();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 100);
        String actionFilter = action != null ? action.trim() : "";
        String where = actionFilter.isEmpty() ? "" : " WHERE action = ?";
        Object[] countArgs = actionFilter.isEmpty() ? new Object[]{} : new Object[]{actionFilter};
        Long total = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM audit_log" + where, Long.class, countArgs);
        Object[] queryArgs = actionFilter.isEmpty()
                ? new Object[]{pageSize, (currentPage - 1) * pageSize}
                : new Object[]{actionFilter, pageSize, (currentPage - 1) * pageSize};
        List<Map<String, Object>> items = jdbcTemplate.query(
                "SELECT id, tenant_id, actor_name, action, target_type, target_id, detail, created_at FROM audit_log"
                        + where + " ORDER BY id DESC LIMIT ? OFFSET ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("tenantId", rs.getLong("tenant_id"));
                    m.put("actorName", rs.getString("actor_name"));
                    m.put("action", rs.getString("action"));
                    m.put("targetType", rs.getString("target_type"));
                    m.put("targetId", rs.getString("target_id"));
                    m.put("detail", rs.getString("detail"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, queryArgs);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total != null ? total : 0L);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    @Data
    public static class ToggleStatusReq {
        private Boolean disabled;
    }

    /** 禁用 / 启用账号：禁用后禁止登录且现有 Token 立即失效 */
    @PatchMapping("/users/{id}/status")
    public ApiResponse<Map<String, Object>> updateStatus(@PathVariable Long id,
                                                         @RequestBody ToggleStatusReq req) {
        requireAdmin();
        if (req == null || req.getDisabled() == null) {
            throw new BizException(400, "缺少 disabled 参数");
        }
        SysUser target = userMapper.selectById(id);
        if (target == null) {
            throw new BizException(404, "用户不存在");
        }
        if (id.equals(TenantContext.getUserId()) && req.getDisabled()) {
            throw new BizException(400, "不能禁用当前登录的管理员账号");
        }
        if (req.getDisabled() && "admin".equalsIgnoreCase(target.getRole()) && enabledAdminCount() <= 1) {
            throw new BizException(400, "至少需要保留一个启用状态的管理员账号");
        }
        SysUser update = new SysUser();
        update.setId(id);
        update.setDisabled(req.getDisabled());
        userMapper.updateById(update);
        auditService.log(req.getDisabled() ? "USER_DISABLE" : "USER_ENABLE", "USER", id,
                "用户「" + target.getUsername() + "」" + (req.getDisabled() ? "被禁用" : "被启用"));
        return ApiResponse.ok(Map.of("id", id, "disabled", req.getDisabled()));
    }

    @Data
    public static class UpdateRoleReq {
        private String role;
    }

    /** 变更全局角色 user / admin：保证至少保留一个启用管理员 */
    @PatchMapping("/users/{id}/role")
    public ApiResponse<Map<String, Object>> updateRole(@PathVariable Long id,
                                                       @RequestBody UpdateRoleReq req) {
        requireAdmin();
        String role = req != null && req.getRole() != null ? req.getRole().trim() : "";
        if (!"user".equals(role) && !"admin".equals(role)) {
            throw new BizException(400, "角色仅支持 user 或 admin");
        }
        SysUser target = userMapper.selectById(id);
        if (target == null) {
            throw new BizException(404, "用户不存在");
        }
        if ("admin".equalsIgnoreCase(target.getRole()) && "user".equals(role) && enabledAdminCount() <= 1) {
            throw new BizException(400, "至少需要保留一个启用状态的管理员账号");
        }
        SysUser update = new SysUser();
        update.setId(id);
        update.setRole(role);
        userMapper.updateById(update);
        auditService.log("USER_ROLE_CHANGE", "USER", id,
                "用户「" + target.getUsername() + "」角色变更为 " + role);
        return ApiResponse.ok(Map.of("id", id, "role", role));
    }

    private long enabledAdminCount() {
        Long count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE role = 'admin' AND disabled = FALSE", Long.class);
        return count != null ? count : 0L;
    }

    /**
     * 删除账号：管理员账号不允许在列表删除；租户最后一名成员删除时清理租户数据，
     * 多成员租户仅删除该用户自己的会话/密钥/评估等个人数据，保留团队知识库。
     */
    @DeleteMapping("/users/{id}")
    @Transactional
    public ApiResponse<Void> deleteUser(@PathVariable Long id) {
        requireAdmin();
        SysUser target = userMapper.selectById(id);
        if (target == null) {
            throw new BizException(404, "用户不存在");
        }
        if (id.equals(TenantContext.getUserId())) {
            throw new BizException(400, "不能删除当前登录账号");
        }
        if ("admin".equalsIgnoreCase(target.getRole())) {
            throw new BizException(400, "管理员账号不允许在用户列表中删除，请先降级为普通用户");
        }
        Long memberCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, target.getTenantId());
        boolean lastMember = memberCount == null || memberCount <= 1;
        if (!lastMember && "OWNER".equalsIgnoreCase(target.getTenantRole())) {
            throw new BizException(400, "该用户是租户所有者，请先在团队页转移所有权后再删除");
        }
        String detail = "删除用户「" + target.getUsername() + "」（租户 " + target.getTenantId()
                + (lastMember ? "，并清理租户数据）" : "，保留团队数据）");
        auditService.log("USER_DELETE", "USER", id, detail);

        jdbcTemplate.update(
                "DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE user_id = ?)", id);
        jdbcTemplate.update("DELETE FROM conversation WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM api_key WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM rag_eval WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM rag_trace WHERE user_id = ?", id);
        if (lastMember) {
            Long tenantId = target.getTenantId();
            jdbcTemplate.update("DELETE FROM kb_chunk WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM kb_document WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM knowledge_base WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM tenant_invite WHERE tenant_id = ?", tenantId);
        }
        userMapper.deleteById(id);
        return ApiResponse.ok(null);
    }

    /** 重置用户密码：生成随机临时密码返回给管理员（M-3 忘记密码的兜底通道） */
    @PostMapping("/users/{id}/reset-password")
    public ApiResponse<Map<String, Object>> resetPassword(@PathVariable Long id) {
        requireAdmin();
        SysUser user = userMapper.selectById(id);
        if (user == null) {
            throw new BizException(404, "用户不存在");
        }
        String tempPassword = "nxr-" + UUID.randomUUID().toString().substring(0, 8);
        SysUser update = new SysUser();
        update.setId(id);
        update.setPasswordHash(passwordEncoder.encode(tempPassword));
        userMapper.updateById(update);
        auditService.log("USER_RESET_PASSWORD", "USER", id, "重置用户「" + user.getUsername() + "」的密码");
        return ApiResponse.ok(Map.of("username", user.getUsername(), "tempPassword", tempPassword));
    }
}
