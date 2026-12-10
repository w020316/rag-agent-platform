package com.ragagent.auth;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.security.JwtTokenProvider;
import com.ragagent.security.TenantContext;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    public static final String TOKEN_COOKIE = "nexusrag_token";

    private final SysUserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;
    private final LoginAttemptService loginAttemptService;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @Data
    public static class AuthRequest {
        @NotBlank(message = "用户名不能为空")
        @Size(min = 2, max = 64, message = "用户名长度需在 2 到 64 个字符之间")
        private String username;
        @NotBlank(message = "密码不能为空")
        @Size(min = 4, max = 128, message = "密码长度需在 4 到 128 个字符之间")
        private String password;
        private String email;
        /** 团队邀请码：注册时携带则加入邀请方租户 */
        private String inviteCode;
    }

    @Data
    public static class ChangePasswordReq {
        @NotBlank(message = "原密码不能为空")
        private String oldPassword;
        @NotBlank(message = "新密码不能为空")
        private String newPassword;
    }

    @Data
    public static class UpdateProfileReq {
        private String email;
    }

    @PostMapping("/register")
    public ApiResponse<Map<String, Object>> register(@Valid @RequestBody AuthRequest req,
                                                     HttpServletRequest request,
                                                     HttpServletResponse response) {
        String username = req.getUsername().trim();
        validatePasswordStrength(req.getPassword());
        Long count = userMapper.selectCount(new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getUsername, username));
        if (count > 0) {
            throw new BizException(409, "用户名已存在");
        }

        // 团队邀请注册：校验邀请码并预占，避免同一邀请码被并发使用
        Long inviteId = null;
        Long invitedTenantId = null;
        String invitedRole = "MEMBER";
        if (req.getInviteCode() != null && !req.getInviteCode().isBlank()) {
            String code = req.getInviteCode().trim();
            Map<String, Object> invite = jdbcTemplate.query(
                    "SELECT id, tenant_id, role FROM tenant_invite WHERE code = ? AND used_by IS NULL AND expires_at > NOW() LIMIT 1",
                    rs -> rs.next()
                            ? Map.of("id", rs.getLong("id"),
                            "tenantId", rs.getLong("tenant_id"),
                            "role", rs.getString("role"))
                            : null,
                    code);
            if (invite == null) {
                throw new BizException(400, "邀请码无效或已过期，请联系团队管理员重新生成");
            }
            inviteId = ((Number) invite.get("id")).longValue();
            invitedTenantId = ((Number) invite.get("tenantId")).longValue();
            invitedRole = String.valueOf(invite.get("role"));
        }

        SysUser user = new SysUser();
        user.setUsername(username);
        user.setPasswordHash(passwordEncoder.encode(req.getPassword()));
        user.setEmail(req.getEmail());
        user.setTenantId(0L);
        user.setRole("user");
        user.setTenantRole(invitedTenantId != null ? invitedRole : "OWNER");
        user.setDisabled(false);
        userMapper.insert(user);
        if (invitedTenantId != null) {
            int claimed = jdbcTemplate.update(
                    "UPDATE tenant_invite SET used_by = ?, used_at = NOW() WHERE id = ? AND used_by IS NULL",
                    user.getId(), inviteId);
            if (claimed != 1) {
                throw new BizException(400, "邀请码已被使用，请重新获取");
            }
            user.setTenantId(invitedTenantId);
        } else {
            user.setTenantId(user.getId());
        }
        userMapper.updateById(user);

        String token = jwtTokenProvider.generateToken(user.getId(), user.getTenantId(), user.getUsername(),
                user.getRole(), user.getTenantRole());
        setAuthCookie(request, response, token);
        return ApiResponse.ok(Map.of("token", token, "username", user.getUsername(), "tenantId", user.getTenantId()));
    }

    @PostMapping("/login")
    public ApiResponse<Map<String, Object>> login(@Valid @RequestBody AuthRequest req,
                                                  HttpServletRequest request,
                                                  HttpServletResponse response) {
        String username = req.getUsername().trim();
        long now = System.currentTimeMillis();
        long lockMinutes = loginAttemptService.getRemainingLockMinutes(username, now);
        if (lockMinutes > 0) {
            throw new BizException(429, "登录失败次数过多，请 " + lockMinutes + " 分钟后再试");
        }

        SysUser user = userMapper.selectOne(new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getUsername, username));
        if (user == null || !passwordEncoder.matches(req.getPassword(), user.getPasswordHash())) {
            int remaining = loginAttemptService.recordFailure(username, now);
            if (remaining <= 0) {
                throw new BizException(429, "连续登录失败次数过多，账号已临时锁定 15 分钟");
            }
            throw new BizException(401, "用户名或密码错误（还可尝试 " + remaining + " 次）");
        }
        if (Boolean.TRUE.equals(user.getDisabled())) {
            throw new BizException(403, "账号已被禁用，请联系管理员");
        }
        loginAttemptService.recordSuccess(username);
        // 记录最后登录时间（管理员用户管理展示，P1-N2）
        SysUser loginTouch = new SysUser();
        loginTouch.setId(user.getId());
        loginTouch.setLastLoginAt(java.time.LocalDateTime.now());
        userMapper.updateById(loginTouch);
        String token = jwtTokenProvider.generateToken(user.getId(), user.getTenantId(), user.getUsername(),
                user.getRole() != null ? user.getRole() : "user",
                user.getTenantRole() != null ? user.getTenantRole() : "OWNER");
        setAuthCookie(request, response, token);
        return ApiResponse.ok(Map.of("token", token, "username", user.getUsername(), "tenantId", user.getTenantId()));
    }

    /** 当前登录用户信息（个人中心 + Cookie 登录态能力探测） */
    @GetMapping("/me")
    public ApiResponse<Map<String, Object>> me() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null) {
            throw new BizException(401, "未登录或登录已过期");
        }
        SysUser user = userMapper.selectById(principal.getUserId());
        Map<String, Object> data = user != null
                ? Map.of(
                        "username", user.getUsername(),
                        "email", user.getEmail() != null ? user.getEmail() : "",
                        "role", user.getRole() != null ? user.getRole() : "user",
                        "tenantRole", user.getTenantRole() != null ? user.getTenantRole() : "OWNER",
                        "tenantId", user.getTenantId())
                : Map.of("username", String.valueOf(principal.getUsername()),
                        "email", "",
                        "role", principal.getRole() != null ? principal.getRole() : "user",
                        "tenantRole", principal.getTenantRole() != null ? principal.getTenantRole() : "OWNER",
                        "tenantId", principal.getTenantId());
        return ApiResponse.ok(data);
    }

    /** 登出：清除 httpOnly Cookie */
    @PostMapping("/logout")
    public ApiResponse<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        clearAuthCookie(request, response);
        return ApiResponse.ok(null);
    }

    /** 个人中心：修改密码（M-2） */
    @PutMapping("/password")
    public ApiResponse<Void> changePassword(@Valid @RequestBody ChangePasswordReq req) {
        Long userId = TenantContext.getUserId();
        SysUser user = userMapper.selectById(userId);
        if (user == null) {
            throw new BizException(404, "用户不存在");
        }
        if (!passwordEncoder.matches(req.getOldPassword(), user.getPasswordHash())) {
            throw new BizException(400, "原密码不正确");
        }
        validatePasswordStrength(req.getNewPassword());
        SysUser update = new SysUser();
        update.setId(userId);
        update.setPasswordHash(passwordEncoder.encode(req.getNewPassword()));
        userMapper.updateById(update);
        return ApiResponse.ok(null);
    }

    /** 个人中心：修改资料（邮箱） */
    @PutMapping("/profile")
    public ApiResponse<Map<String, Object>> updateProfile(@RequestBody UpdateProfileReq req) {
        Long userId = TenantContext.getUserId();
        SysUser user = userMapper.selectById(userId);
        if (user == null) {
            throw new BizException(404, "用户不存在");
        }
        if (req.getEmail() != null && !req.getEmail().isBlank()) {
            String email = req.getEmail().trim();
            if (!email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
                throw new BizException(400, "邮箱格式不正确");
            }
            SysUser update = new SysUser();
            update.setId(userId);
            update.setEmail(email);
            userMapper.updateById(update);
        }
        return ApiResponse.ok(Map.of("username", user.getUsername(), "email", req.getEmail() != null ? req.getEmail() : ""));
    }

    /** 个人中心：注销账号（删除本人全部数据后删除账号） */
    @DeleteMapping("/account")
    public ApiResponse<Void> deleteAccount(HttpServletRequest request, HttpServletResponse response) {
        Long userId = TenantContext.getUserId();
        Long tenantId = TenantContext.getTenantId();
        if ("admin".equalsIgnoreCase(TenantContext.get().getRole())) {
            throw new BizException(400, "管理员账号不允许自助注销");
        }
        Long memberCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, tenantId);
        boolean lastMember = memberCount == null || memberCount <= 1;
        if (!lastMember) {
            // 团队成员注销：只清理个人数据，共享知识库与工具保留给团队
            SysUser current = userMapper.selectById(userId);
            if (current != null && "OWNER".equalsIgnoreCase(current.getTenantRole())) {
                throw new BizException(400, "你是团队所有者，请先在团队页转移所有权后再注销账号");
            }
            jdbcTemplate.update(
                    "DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE user_id = ?)", userId);
            jdbcTemplate.update("DELETE FROM conversation WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM api_key WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM rag_trace WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM rag_eval WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM sys_user WHERE id = ?", userId);
            clearAuthCookie(request, response);
            return ApiResponse.ok(null);
        }
        // 租户最后一名成员：清理该租户全部数据
        jdbcTemplate.update("DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE tenant_id = ? AND user_id = ?)", tenantId, userId);
        jdbcTemplate.update("DELETE FROM conversation WHERE tenant_id = ? AND user_id = ?", tenantId, userId);
        jdbcTemplate.update("DELETE FROM kb_chunk WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM kb_document WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM knowledge_base WHERE tenant_id = ? AND owner_id = ?", tenantId, userId);
        jdbcTemplate.update("DELETE FROM rag_trace WHERE tenant_id = ? AND user_id = ?", tenantId, userId);
        jdbcTemplate.update("DELETE FROM rag_eval WHERE tenant_id = ? AND user_id = ?", tenantId, userId);
        jdbcTemplate.update("DELETE FROM api_key WHERE tenant_id = ? AND user_id = ?", tenantId, userId);
        jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM tenant_invite WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM sys_user WHERE id = ? AND tenant_id = ?", userId, tenantId);
        clearAuthCookie(request, response);
        return ApiResponse.ok(null);
    }

    /** 注册/改密码强度校验（C-3）：至少 6 位且同时包含字母与数字 */
    static void validatePasswordStrength(String password) {
        if (password == null || password.length() < 6) {
            throw new BizException(400, "密码强度不足：至少需要 6 个字符");
        }
        boolean hasLetter = password.chars().anyMatch(Character::isLetter);
        boolean hasDigit = password.chars().anyMatch(Character::isDigit);
        if (!hasLetter || !hasDigit) {
            throw new BizException(400, "密码强度不足：需同时包含字母和数字");
        }
    }

    /**
     * C-14：httpOnly Cookie 登录态。
     * 跨站场景（*.onrender.com 前后端不同子域）需 SameSite=None; Secure；
     * 本地 HTTP 开发环境退化为 SameSite=Lax。
     */
    private void setAuthCookie(HttpServletRequest request, HttpServletResponse response, String token) {
        String value = TOKEN_COOKIE + "=" + token + "; Path=/; HttpOnly; Max-Age=86400";
        if (request.isSecure()) {
            value += "; SameSite=None; Secure";
        } else {
            value += "; SameSite=Lax";
        }
        response.addHeader("Set-Cookie", value);
    }

    private void clearAuthCookie(HttpServletRequest request, HttpServletResponse response) {
        String value = TOKEN_COOKIE
                + "=; Path=/; HttpOnly; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
        if (request.isSecure()) {
            value += "; SameSite=None; Secure";
        } else {
            value += "; SameSite=Lax";
        }
        response.addHeader("Set-Cookie", value);
    }
}
