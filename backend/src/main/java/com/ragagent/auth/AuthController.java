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
    private final org.springframework.beans.factory.ObjectProvider<org.springframework.mail.javamail.JavaMailSender> mailSenderProvider;
    private final PasswordResetMailer passwordResetMailer;

    @org.springframework.beans.factory.annotation.Value("${app.public-url:https://nexusrag-app.onrender.com}")
    private String publicUrl;

    @org.springframework.beans.factory.annotation.Value("${spring.mail.host:}")
    private String mailHost;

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

    /** 注册请求：用户名走统一白名单（禁用 <script> 等特殊字符） */
    @Data
    public static class RegisterRequest {
        @NotBlank(message = "用户名不能为空")
        @Size(min = 2, max = 32, message = "用户名长度需在 2 到 32 个字符之间")
        @jakarta.validation.constraints.Pattern(
                regexp = AuthController.USERNAME_REGEX,
                message = "用户名仅支持中英文、数字、下划线、点与短横线（2-32 个字符），不能包含空格或特殊字符")
        private String username;
        @NotBlank(message = "密码不能为空")
        @Size(min = 4, max = 128, message = "密码长度需在 4 到 128 个字符之间")
        private String password;
        private String email;
        /** 团队邀请码：注册时携带则加入邀请方租户 */
        private String inviteCode;
    }

    /** 用户名白名单：中英文、数字、下划线、点与短横线，2-32 字符 */
    public static final String USERNAME_REGEX = "^[A-Za-z0-9_\\u4e00-\\u9fa5.-]{2,32}$";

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
        private String nickname;
        private String avatar;
    }

    @Data
    public static class ForgotPasswordReq {
        private String account;
    }

    @Data
    public static class ResetPasswordReq {
        @NotBlank(message = "重置令牌不能为空")
        private String token;
        @NotBlank(message = "新密码不能为空")
        private String newPassword;
    }

    @PostMapping("/register")
    public ApiResponse<Map<String, Object>> register(@Valid @RequestBody RegisterRequest req,
                                                     HttpServletRequest request,
                                                     HttpServletResponse response) {
        String username = req.getUsername().trim();
        validateUsername(username);
        validatePasswordStrength(req.getPassword());
        String registerEmail = req.getEmail() != null ? req.getEmail().trim() : "";
        if (!registerEmail.isEmpty()) {
            validateEmail(registerEmail);
        }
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
        user.setEmail(registerEmail.isEmpty() ? null : registerEmail);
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

        String token = issueTokenAndSession(user, request, response);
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
        // 记录最后登录时间（管理员用户管理展示，P1-N2）：显式 SQL 避免 MyBatis-Plus 更新策略忽略字段
        jdbcTemplate.update("UPDATE sys_user SET last_login_at = NOW() WHERE id = ?", user.getId());
        String token = issueTokenAndSession(user, request, response);
        return ApiResponse.ok(Map.of("token", token, "username", user.getUsername(), "tenantId", user.getTenantId()));
    }

    /** 生成 Token、登记登录设备会话并写入 Cookie */
    private String issueTokenAndSession(SysUser user, HttpServletRequest request, HttpServletResponse response) {
        String jti = java.util.UUID.randomUUID().toString().replace("-", "");
        String token = jwtTokenProvider.generateToken(user.getId(), user.getTenantId(), user.getUsername(),
                user.getRole() != null ? user.getRole() : "user",
                user.getTenantRole() != null ? user.getTenantRole() : "OWNER", jti);
        try {
            String ua = request.getHeader("User-Agent");
            jdbcTemplate.update(
                    "INSERT INTO sys_session (user_id, jti, user_agent, ip) VALUES (?, ?, ?, ?)",
                    user.getId(), jti,
                    ua != null && ua.length() > 250 ? ua.substring(0, 250) : ua,
                    clientIp(request));
        } catch (Exception ignored) {
            // 会话登记失败不阻断登录
        }
        setAuthCookie(request, response, token);
        return token;
    }

    private String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }

    /** 当前登录用户信息（个人中心 + Cookie 登录态能力探测） */
    @GetMapping("/me")
    public ApiResponse<Map<String, Object>> me() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null) {
            throw new BizException(401, "未登录或登录已过期");
        }
        SysUser user = userMapper.selectById(principal.getUserId());
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("username", user != null ? user.getUsername() : principal.getUsername());
        data.put("nickname", user != null && user.getNickname() != null && !user.getNickname().isBlank()
                ? user.getNickname() : (user != null ? user.getUsername() : principal.getUsername()));
        data.put("avatar", user != null && user.getAvatar() != null ? user.getAvatar() : "robot");
        data.put("email", user != null && user.getEmail() != null ? user.getEmail() : "");
        data.put("role", user != null && user.getRole() != null ? user.getRole()
                : (principal.getRole() != null ? principal.getRole() : "user"));
        data.put("tenantRole", user != null && user.getTenantRole() != null ? user.getTenantRole()
                : (principal.getTenantRole() != null ? principal.getTenantRole() : "OWNER"));
        data.put("tenantId", user != null ? user.getTenantId() : principal.getTenantId());
        return ApiResponse.ok(data);
    }

    /** 登出：吊销当前会话并清除 httpOnly Cookie */
    @PostMapping("/logout")
    public ApiResponse<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        String token = resolveToken(request);
        if (token != null) {
            try {
                String jti = jwtTokenProvider.parseTokenWithJti(token).jti();
                if (jti != null) {
                    jdbcTemplate.update("UPDATE sys_session SET revoked = TRUE WHERE jti = ?", jti);
                }
            } catch (Exception ignored) {
                // Token 已失效时仅清 Cookie
            }
        }
        clearAuthCookie(request, response);
        return ApiResponse.ok(null);
    }

    /** 登录设备/会话列表（当前设备标记 current） */
    @GetMapping("/sessions")
    public ApiResponse<java.util.List<Map<String, Object>>> sessions(HttpServletRequest request) {
        Long userId = TenantContext.getUserId();
        String currentJti = currentJti(request);
        java.util.List<Map<String, Object>> items = jdbcTemplate.query(
                "SELECT id, jti, user_agent, ip, created_at, last_seen_at FROM sys_session "
                        + "WHERE user_id = ? AND revoked = FALSE AND created_at > NOW() - INTERVAL '30 days' "
                        + "ORDER BY last_seen_at DESC",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("userAgent", rs.getString("user_agent"));
                    m.put("ip", rs.getString("ip"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    m.put("lastSeenAt", rs.getTimestamp("last_seen_at") != null
                            ? rs.getTimestamp("last_seen_at").toLocalDateTime().toString() : null);
                    m.put("current", currentJti != null && currentJti.equals(rs.getString("jti")));
                    return m;
                }, userId);
        return ApiResponse.ok(items);
    }

    /** 注销指定设备会话 */
    @DeleteMapping("/sessions/{id}")
    public ApiResponse<Void> revokeSession(@PathVariable Long id, HttpServletRequest request) {
        Long userId = TenantContext.getUserId();
        int updated = jdbcTemplate.update(
                "UPDATE sys_session SET revoked = TRUE WHERE id = ? AND user_id = ?", id, userId);
        if (updated == 0) {
            throw new BizException(404, "会话不存在");
        }
        return ApiResponse.ok(null);
    }

    /** 注销除当前设备外的全部会话 */
    @DeleteMapping("/sessions")
    public ApiResponse<Map<String, Object>> revokeOtherSessions(HttpServletRequest request) {
        Long userId = TenantContext.getUserId();
        String currentJti = currentJti(request);
        // 与会话列表口径一致：仅注销最近 30 天创建的有效会话，避免返回数量与列表可见数量不一致
        int updated = currentJti == null
                ? jdbcTemplate.update(
                        "UPDATE sys_session SET revoked = TRUE WHERE user_id = ? AND revoked = FALSE AND created_at > NOW() - INTERVAL '30 days'",
                        userId)
                : jdbcTemplate.update(
                        "UPDATE sys_session SET revoked = TRUE WHERE user_id = ? AND revoked = FALSE AND created_at > NOW() - INTERVAL '30 days' AND jti <> ?",
                        userId, currentJti);
        return ApiResponse.ok(Map.of("revoked", updated));
    }

    /** 清理历史/命令行设备会话：超过 days 天未活跃，或 User-Agent 为命令行客户端（PowerShell/curl/Python 等），保留当前设备 */
    @DeleteMapping("/sessions/stale")
    public ApiResponse<Map<String, Object>> revokeStaleSessions(@RequestParam(required = false) Integer days,
                                                               HttpServletRequest request) {
        Long userId = TenantContext.getUserId();
        int keepDays = days == null ? 30 : Math.min(Math.max(days, 1), 3650);
        String currentJti = currentJti(request);
        String sql = "UPDATE sys_session SET revoked = TRUE WHERE user_id = ? AND revoked = FALSE "
                + (currentJti == null ? "" : "AND jti <> ? ")
                + "AND (last_seen_at < NOW() - (? * INTERVAL '1 day') "
                + "OR COALESCE(user_agent, '') ~* '(powershell|curl|python|postman|httpie|wget|node|axios|okhttp|java/|go-http)')";
        int updated;
        if (currentJti == null) {
            updated = jdbcTemplate.update(sql, userId, keepDays);
        } else {
            updated = jdbcTemplate.update(sql, userId, currentJti, keepDays);
        }
        return ApiResponse.ok(Map.of("revoked", updated));
    }

    /** 个人操作日志：仅返回当前账号作为操作人的审计记录 */
    @GetMapping("/audit-logs")
    public ApiResponse<java.util.Map<String, Object>> myAuditLogs(@RequestParam(required = false) Integer page,
                                                                  @RequestParam(required = false) Integer size) {
        Long userId = TenantContext.getUserId();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 100);
        Long total = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM audit_log WHERE actor_id = ?", Long.class, userId);
        java.util.List<java.util.Map<String, Object>> items = jdbcTemplate.query(
                "SELECT id, action, target_type, target_id, detail, created_at FROM audit_log "
                        + "WHERE actor_id = ? ORDER BY id DESC LIMIT ? OFFSET ?",
                (rs, rowNum) -> {
                    java.util.Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("action", rs.getString("action"));
                    m.put("targetType", rs.getString("target_type"));
                    m.put("targetId", rs.getString("target_id"));
                    m.put("detail", rs.getString("detail"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, userId, pageSize, (currentPage - 1) * pageSize);
        java.util.Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total != null ? total : 0L);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    private String currentJti(HttpServletRequest request) {        String token = resolveToken(request);
        if (token == null) return null;
        try {
            return jwtTokenProvider.parseTokenWithJti(token).jti();
        } catch (Exception e) {
            return null;
        }
    }

    private String resolveToken(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            return header.substring(7);
        }
        jakarta.servlet.http.Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (jakarta.servlet.http.Cookie cookie : cookies) {
                if (TOKEN_COOKIE.equals(cookie.getName()) && cookie.getValue() != null
                        && !cookie.getValue().isBlank()) {
                    return cookie.getValue();
                }
            }
        }
        return null;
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

    /** 个人中心：修改资料（邮箱 / 昵称 / 头像） */
    @PutMapping("/profile")
    public ApiResponse<Map<String, Object>> updateProfile(@RequestBody UpdateProfileReq req) {
        Long userId = TenantContext.getUserId();
        SysUser user = userMapper.selectById(userId);
        if (user == null) {
            throw new BizException(404, "用户不存在");
        }
        SysUser update = new SysUser();
        update.setId(userId);
        boolean changed = false;
        if (req.getEmail() != null) {
            String email = req.getEmail().trim();
            if (email.isEmpty()) {
                // A3：显式传空字符串表示清除绑定邮箱（updateById 默认忽略 null，需单独置空）
                jdbcTemplate.update("UPDATE sys_user SET email = NULL WHERE id = ?", userId);
                user.setEmail(null);
            } else {
                validateEmail(email);
                update.setEmail(email);
                user.setEmail(email);
                changed = true;
            }
        }
        if (req.getNickname() != null) {
            String nickname = req.getNickname().trim();
            if (nickname.isEmpty()) {
                throw new BizException(400, "昵称不能为空");
            }
            if (nickname.length() > 30) {
                throw new BizException(400, "昵称不能超过 30 个字符");
            }
            update.setNickname(nickname);
            user.setNickname(nickname);
            changed = true;
        }
        if (req.getAvatar() != null && !req.getAvatar().isBlank()) {
            String avatar = req.getAvatar().trim();
            java.util.Set<String> allowed = java.util.Set.of(
                    "robot", "cat", "fox", "panda", "owl", "rocket", "leaf", "star");
            if (!allowed.contains(avatar)) {
                throw new BizException(400, "不支持的头像标识");
            }
            update.setAvatar(avatar);
            user.setAvatar(avatar);
            changed = true;
        }
        if (changed) {
            userMapper.updateById(update);
        }
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("username", user.getUsername());
        data.put("nickname", user.getNickname() != null ? user.getNickname() : user.getUsername());
        data.put("avatar", user.getAvatar() != null ? user.getAvatar() : "robot");
        data.put("email", user.getEmail() != null ? user.getEmail() : "");
        return ApiResponse.ok(data);
    }

    /** 忘记密码：若邮件服务已配置且账号绑定邮箱，发送 30 分钟有效的重置链接 */
    @PostMapping("/forgot")
    public ApiResponse<Map<String, Object>> forgotPassword(@RequestBody ForgotPasswordReq req) {
        String account = req != null && req.getAccount() != null ? req.getAccount().trim() : "";
        if (account.isEmpty()) {
            throw new BizException(400, "请输入用户名或邮箱");
        }
        SysUser user = userMapper.selectOne(new LambdaQueryWrapper<SysUser>()
                .and(w -> w.eq(SysUser::getUsername, account).or().eq(SysUser::getEmail, account))
                .last("LIMIT 1"));
        var mailSender = mailSenderProvider.getIfAvailable();
        boolean mailConfigured = mailSender != null && mailHost != null && !mailHost.isBlank();
        boolean mailAvailable = MailAvailability.isUsable(mailConfigured);
        boolean emailSent = false;
        boolean hadEmail = user != null && user.getEmail() != null && !user.getEmail().isBlank();
        if (user != null && hadEmail && mailAvailable) {
            String token = java.util.UUID.randomUUID().toString().replace("-", "");
            try {
                jdbcTemplate.update(
                        "INSERT INTO password_reset_token (user_id, token, expires_at) VALUES (?, ?, NOW() + INTERVAL '30 minutes')",
                        user.getId(), token);
                // P3-14：同步发送并按 SMTP 真实结果设置 emailSent（仅发送成功才算已送达）
                emailSent = passwordResetMailer.sendResetLink(
                        user.getEmail(), publicUrl + "/reset-password?token=" + token);
            } catch (Exception e) {
                MailAvailability.markFailure();
                // 令牌落库失败时回退到管理员重置通道
            }
        }
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("mailConfigured", mailConfigured);
        data.put("mailAvailable", mailConfigured && MailAvailability.isUsable(mailConfigured));
        data.put("emailSent", emailSent);
        // 防账号枚举：无论账号是否存在/是否绑定邮箱/发送是否成功，统一返回相同文案，
        // 不暴露账号存在性或邮箱绑定状态。
        String message;
        if (!mailConfigured) {
            message = "当前平台未配置邮件服务，请联系团队所有者/管理员重置密码";
        } else if (!mailAvailable) {
            message = "邮件服务当前暂不可用，暂时无法发送重置链接；请联系团队所有者/管理员重置密码";
        } else {
            message = "如果该账号已绑定邮箱，重置链接将在 30 分钟内发送至该邮箱，请留意查收；如未收到，请联系团队所有者/管理员重置密码";
        }
        data.put("message", message);
        return ApiResponse.ok(data);
    }

    /** 重置链接预校验（B27）：页面加载时即告知链接是否有效，而不是等填写完新密码提交后才报错 */
    @GetMapping("/reset-password/validate")
    public ApiResponse<Map<String, Object>> validateResetPasswordToken(@RequestParam(required = false) String token) {
        String t = token == null ? "" : token.trim();
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        if (t.isEmpty()) {
            data.put("valid", false);
            data.put("reason", "missing");
            return ApiResponse.ok(data);
        }
        java.util.List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT used, (expires_at > NOW()) AS fresh FROM password_reset_token "
                        + "WHERE token = ? ORDER BY id DESC LIMIT 1",
                (rs, rowNum) -> {
                    Map<String, Object> row = new java.util.LinkedHashMap<>();
                    row.put("used", rs.getBoolean("used"));
                    row.put("fresh", rs.getBoolean("fresh"));
                    return row;
                },
                t);
        if (rows.isEmpty()) {
            data.put("valid", false);
            data.put("reason", "invalid");
        } else if (Boolean.TRUE.equals(rows.get(0).get("used"))) {
            data.put("valid", false);
            data.put("reason", "used");
        } else if (!Boolean.TRUE.equals(rows.get(0).get("fresh"))) {
            data.put("valid", false);
            data.put("reason", "expired");
        } else {
            data.put("valid", true);
            data.put("reason", "ok");
        }
        return ApiResponse.ok(data);
    }

    /** 通过邮件令牌重置密码：一次性、30 分钟有效，成功后吊销全部登录会话 */
    @PostMapping("/reset-password")
    public ApiResponse<Void> resetPassword(@RequestBody ResetPasswordReq req) {
        String token = req.getToken().trim();
        validatePasswordStrength(req.getNewPassword());
        java.util.List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT id, user_id FROM password_reset_token "
                        + "WHERE token = ? AND used = FALSE AND expires_at > NOW() LIMIT 1",
                (rs, rowNum) -> Map.of("id", rs.getLong("id"), "userId", rs.getLong("user_id")),
                token);
        if (rows.isEmpty()) {
            throw new BizException(400, "重置链接无效或已过期，请重新发起找回");
        }
        Long tokenId = ((Number) rows.get(0).get("id")).longValue();
        Long userId = ((Number) rows.get(0).get("userId")).longValue();
        SysUser update = new SysUser();
        update.setId(userId);
        update.setPasswordHash(passwordEncoder.encode(req.getNewPassword()));
        userMapper.updateById(update);
        jdbcTemplate.update("UPDATE password_reset_token SET used = TRUE WHERE id = ?", tokenId);
        jdbcTemplate.update("UPDATE sys_session SET revoked = TRUE WHERE user_id = ?", userId);
        return ApiResponse.ok(null);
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
            jdbcTemplate.update("DELETE FROM rag_eval_batch_item WHERE batch_id IN "
                    + "(SELECT id FROM rag_eval_batch WHERE user_id = ?)", userId);
            jdbcTemplate.update("DELETE FROM rag_eval_batch WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM sys_session WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM password_reset_token WHERE user_id = ?", userId);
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

    /** 用户名统一白名单校验（注册/改名等写入入口共用） */
    public static void validateUsername(String username) {
        if (username == null || username.isBlank() || !username.matches(USERNAME_REGEX)) {
            throw new BizException(400,
                    "用户名仅支持中英文、数字、下划线、点与短横线（2-32 个字符），不能包含空格或特殊字符");
        }
    }

    /** 注册/改密码强度校验（C-3）：至少 6 位且同时包含字母与数字 */
    public static void validatePasswordStrength(String password) {
        if (password == null || password.length() < 6) {
            throw new BizException(400, "密码强度不足：至少需要 6 个字符");
        }
        boolean hasLetter = password.chars().anyMatch(Character::isLetter);
        boolean hasDigit = password.chars().anyMatch(Character::isDigit);
        if (!hasLetter || !hasDigit) {
            throw new BizException(400, "密码强度不足：需同时包含字母和数字");
        }
    }

    /** 邮箱统一校验：格式 + 最长 128 字符（与数据库列宽一致，避免落库 500/误导性 409） */
    public static void validateEmail(String email) {
        if (email == null) return;
        if (email.length() > 128) {
            throw new BizException(400, "邮箱长度不能超过 128 个字符");
        }
        if (!email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw new BizException(400, "邮箱格式不正确");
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
