package com.ragagent.controller;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.security.TenantContext;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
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
        return ApiResponse.ok(Map.of("username", user.getUsername(), "tempPassword", tempPassword));
    }
}
