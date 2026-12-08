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

    @GetMapping("/users")
    public ApiResponse<List<Map<String, Object>>> users() {
        requireAdmin();
        List<SysUser> users = userMapper.selectList(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SysUser>()
                .orderByAsc(SysUser::getId));
        List<Map<String, Object>> data = users.stream().map(u -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", u.getId());
            m.put("username", u.getUsername());
            m.put("email", u.getEmail());
            m.put("role", u.getRole());
            m.put("tenantId", u.getTenantId());
            m.put("createdAt", u.getCreatedAt());
            return m;
        }).toList();
        return ApiResponse.ok(data);
    }

    @GetMapping("/stats")
    public ApiResponse<Map<String, Object>> stats() {
        requireAdmin();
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
