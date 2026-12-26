package com.ragagent.auth;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.common.DateParamUtils;
import com.ragagent.observability.AuditService;
import com.ragagent.security.ApiKeyAuthFilter;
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

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private AuditService auditService;

    private static final java.util.concurrent.ConcurrentHashMap<Long, Long> FORGOT_ACCOUNT_COOLDOWN =
            new java.util.concurrent.ConcurrentHashMap<>();
    private static final String DUMMY_BCRYPT_HASH =
            new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder().encode("dummy-timing-equalizer");
    private static final String FORGOT_UNIFIED_MESSAGE =
            "如果该账号已绑定有效邮箱，重置链接将在稍后发送。若长时间未收到，请联系管理员重置密码。";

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
        @Size(max = 128, message = "密码长度不能超过 128 个字符")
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
        @Size(min = 6, max = 128, message = "密码长度需在 6 到 128 个字符之间")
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
        @Size(min = 6, max = 128, message = "密码长度需在 6 到 128 个字符之间")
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
        @Size(min = 6, max = 128, message = "密码长度需在 6 到 128 个字符之间")
        private String newPassword;
    }

    @Data
    public static class DeleteAccountReq {
        @NotBlank(message = "请输入当前登录密码")
        private String password;
        @NotBlank(message = "请输入确认用户名")
        private String confirmUsername;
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
                .apply("LOWER(username) = LOWER({0})", username));
        if (count > 0) {
            throw new BizException(409, "用户名已存在（用户名不区分大小写）");
        }

        // 团队邀请注册：校验邀请码并预占，避免同一邀请码被并发使用
        Long inviteId = null;
        Long invitedTenantId = null;
        String invitedRole = "MEMBER";
        String invitedDepartment = null;
        String invitedNote = null;
        if (req.getInviteCode() != null && !req.getInviteCode().isBlank()) {
            String code = req.getInviteCode().trim();
            Map<String, Object> invite = jdbcTemplate.query(
                    "SELECT id, tenant_id, role, department, note FROM tenant_invite "
                            + "WHERE code = ? AND used_by IS NULL AND revoked = FALSE AND expires_at > NOW() LIMIT 1",
                    rs -> {
                        if (!rs.next()) return null;
                        Map<String, Object> m = new java.util.HashMap<>();
                        m.put("id", rs.getLong("id"));
                        m.put("tenantId", rs.getLong("tenant_id"));
                        m.put("role", rs.getString("role"));
                        m.put("department", rs.getString("department"));
                        m.put("note", rs.getString("note"));
                        return m;
                    },
                    code);
            if (invite == null) {
                throw new BizException(400, "邀请码无效、已撤销或已过期，请联系团队管理员重新生成");
            }
            inviteId = ((Number) invite.get("id")).longValue();
            invitedTenantId = ((Number) invite.get("tenantId")).longValue();
            invitedRole = String.valueOf(invite.get("role"));
            Object dept = invite.get("department");
            Object n = invite.get("note");
            invitedDepartment = dept != null && !dept.toString().isBlank() ? dept.toString().trim() : null;
            invitedNote = n != null && !n.toString().isBlank() ? n.toString().trim() : null;
        }

        SysUser user = new SysUser();
        user.setUsername(username);
        user.setPasswordHash(passwordEncoder.encode(req.getPassword()));
        user.setEmail(registerEmail.isEmpty() ? null : registerEmail);
        user.setTenantId(0L);
        user.setRole("user");
        user.setTenantRole(invitedTenantId != null ? invitedRole : "OWNER");
        user.setDepartment(invitedDepartment);
        user.setNote(invitedNote);
        user.setDisabled(false);
        try {
            userMapper.insert(user);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw new BizException(409, "用户名已存在（用户名不区分大小写）");
        }
        if (invitedTenantId != null) {
            int claimed = jdbcTemplate.update(
                    "UPDATE tenant_invite SET used_by = ?, used_at = NOW() "
                            + "WHERE id = ? AND used_by IS NULL AND revoked = FALSE",
                    user.getId(), inviteId);
            if (claimed != 1) {
                throw new BizException(400, "邀请码已被使用或撤销，请重新获取");
            }
            user.setTenantId(invitedTenantId);
        } else {
            user.setTenantId(user.getId());
        }
        userMapper.updateById(user);
        writeAudit(user.getTenantId(), user.getId(), user.getUsername(), "REGISTER", user.getId(), "注册账号");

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
        SysUser user = findByUsernameIgnoreCase(username);
        if (lockMinutes > 0) {
            writeAudit(user != null ? user.getTenantId() : 0L, user != null ? user.getId() : null, username,
                    "LOGIN_LOCKED", user != null ? user.getId() : null, "账号因连续登录失败被锁定");
            throw new BizException(429, "登录失败次数过多，请 " + lockMinutes + " 分钟后再试");
        }

        if (user == null || !passwordEncoder.matches(req.getPassword(), user.getPasswordHash())) {
            int remaining = loginAttemptService.recordFailure(username, now);
            if (remaining <= 0) {
                writeAudit(user != null ? user.getTenantId() : 0L, user != null ? user.getId() : null, username,
                        "LOGIN_LOCKED", user != null ? user.getId() : null, "账号因连续登录失败被锁定");
                throw new BizException(429, "连续登录失败次数过多，账号已临时锁定 15 分钟");
            }
            writeAudit(user != null ? user.getTenantId() : 0L, user != null ? user.getId() : null, username,
                    "LOGIN_FAILED", user != null ? user.getId() : null,
                    "登录失败（用户名：「" + username + "」，剩余尝试 " + Math.max(0, remaining) + " 次）");
            throw new BizException(401, "用户名或密码错误（还可尝试 " + remaining + " 次）");
        }
        if (Boolean.TRUE.equals(user.getDisabled())) {
            writeAudit(user.getTenantId(), user.getId(), username, "LOGIN_DISABLED", user.getId(), "禁用账号尝试登录被拒绝");
            throw new BizException(403, "账号已被禁用，请联系管理员");
        }
        loginAttemptService.recordSuccess(username);
        writeAudit(user.getTenantId(), user.getId(), user.getUsername(), "LOGIN_SUCCESS", user.getId(), "登录成功");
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
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal != null) {
            writeAudit(principal.getTenantId(), principal.getUserId(), principal.getUsername(),
                    "LOGOUT", principal.getUserId(), "退出登录");
        }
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

    /** 个人操作日志：强制只查 actor_id = 当前用户，支持 action / from / to / 分页筛选 */
    @GetMapping("/audit-logs")
    public ApiResponse<java.util.Map<String, Object>> myAuditLogs(@RequestParam(required = false) Integer page,
                                                                  @RequestParam(required = false) Integer size,
                                                                  @RequestParam(required = false) String action,
                                                                  @RequestParam(required = false) String from,
                                                                  @RequestParam(required = false) String to) {
        Long userId = TenantContext.getUserId();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 500);
        StringBuilder where = new StringBuilder(" WHERE actor_id = ?");
        java.util.List<Object> args = new java.util.ArrayList<>();
        args.add(userId);
        if (action != null && !action.isBlank()) {
            String a = action.trim();
            if (!a.matches("^[A-Z0-9_]{1,63}\\*?$")) {
                throw new BizException(400, "action 参数格式不正确（仅支持大写字母、数字、下划线及可选尾部 *）");
            }
            if (a.endsWith("*")) {
                where.append(" AND action LIKE ? ESCAPE '\\'");
                args.add(a.substring(0, a.length() - 1).replace("_", "\\_") + "%");
            } else {
                where.append(" AND action = ?");
                args.add(a);
            }
        }
        String fromDate = DateParamUtils.validate(from);
        String toDate = DateParamUtils.validate(to);
        if (fromDate != null) {
            where.append(" AND created_at >= ?::timestamp");
            args.add(fromDate);
        }
        if (toDate != null) {
            where.append(" AND created_at < (?::timestamp + INTERVAL '1 day')");
            args.add(toDate);
        }
        Long total = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM audit_log" + where, Long.class, args.toArray());
        java.util.List<Object> queryArgs = new java.util.ArrayList<>(args);
        queryArgs.add(pageSize);
        queryArgs.add((currentPage - 1) * pageSize);
        java.util.List<java.util.Map<String, Object>> items = jdbcTemplate.query(
                "SELECT id, action, target_type, target_id, detail, created_at FROM audit_log"
                        + where + " ORDER BY id DESC LIMIT ? OFFSET ?",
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
                }, queryArgs.toArray());
        java.util.Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total != null ? total : 0L);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    public ApiResponse<java.util.Map<String, Object>> myAuditLogs(Integer page, Integer size) {
        return myAuditLogs(page, size, null, null, null);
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

    /** 个人中心：修改密码（M-2 / P2-2）：禁止新旧密码相同，并撤销除当前令牌外的全部其他会话 */
    @PutMapping("/password")
    public ApiResponse<Map<String, Object>> changePassword(@Valid @RequestBody ChangePasswordReq req,
                                                            HttpServletRequest request) {
        Long userId = TenantContext.getUserId();
        SysUser user = userMapper.selectById(userId);
        if (user == null) {
            throw new BizException(404, "用户不存在");
        }
        if (!passwordEncoder.matches(req.getOldPassword(), user.getPasswordHash())) {
            throw new BizException(400, "原密码不正确");
        }
        validatePasswordStrength(req.getNewPassword());
        if (req.getNewPassword().equals(req.getOldPassword())
                || passwordEncoder.matches(req.getNewPassword(), user.getPasswordHash())) {
            throw new BizException(400, "新密码不能与原密码相同，请使用不同的密码");
        }
        SysUser update = new SysUser();
        update.setId(userId);
        update.setPasswordHash(passwordEncoder.encode(req.getNewPassword()));
        userMapper.updateById(update);

        String currentJti = currentJti(request);
        int revoked;
        if (currentJti != null && !currentJti.isBlank()) {
            revoked = jdbcTemplate.update(
                    "UPDATE sys_session SET revoked = TRUE WHERE user_id = ? AND revoked = FALSE AND jti <> ?",
                    userId, currentJti);
        } else {
            revoked = jdbcTemplate.update(
                    "UPDATE sys_session SET revoked = TRUE WHERE user_id = ? AND revoked = FALSE", userId);
        }
        SysUser current = userMapper.selectById(userId);
        Long tId = current != null ? current.getTenantId() : TenantContext.getTenantId();
        writeAudit(tId, userId, current != null ? current.getUsername() : null,
                "PASSWORD_CHANGE", userId, "修改密码成功，注销其他登录会话 " + revoked + " 个");
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("revokedOtherSessions", revoked);
        return ApiResponse.ok(data);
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
            if (nickname.contains("<") || nickname.contains(">")) {
                throw new BizException(400, "名称不能包含 < 或 > 尖括号");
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

    /**
     * 忘记密码：同步只生成本地 token 并提交异步投递，立即返回恒定文案与 HTTP 200。
     * 无论账号是否存在、是否绑定邮箱、SMTP 是否可用，响应体完全一致（防枚举与时序侧信道缓解）。
     */
    @PostMapping("/forgot")
    public ApiResponse<Map<String, Object>> forgotPassword(@RequestBody ForgotPasswordReq req) {
        String account = req != null && req.getAccount() != null ? req.getAccount().trim() : "";
        if (account.isEmpty()) {
            throw new BizException(400, "请输入用户名或邮箱");
        }
        SysUser user = userMapper.selectOne(new LambdaQueryWrapper<SysUser>()
                .and(w -> w.apply("LOWER(username) = LOWER({0})", account)
                        .or().apply("LOWER(email) = LOWER({0})", account))
                .last("LIMIT 1"));
        boolean hadEmail = user != null && user.getEmail() != null && !user.getEmail().isBlank();
        // 所有分支统一执行一次真实强度 BCrypt 比对（放在同一位置，抹平时序差异）
        passwordEncoder.matches("timing-equalizer-" + java.util.UUID.randomUUID(), DUMMY_BCRYPT_HASH);
        if (user != null && hadEmail) {
            long now = System.currentTimeMillis();
            // 容量保护：防止海量不同 userId 撑大内存（超过 1 万时顺手清理已过冷却期的条目）
            if (FORGOT_ACCOUNT_COOLDOWN.size() > 10_000) {
                FORGOT_ACCOUNT_COOLDOWN.entrySet().removeIf(e -> now - e.getValue() >= 60_000L);
            }
            // 单账号找回冷却 60 秒，防止轮换 XFF 对同一邮箱刷信/堆积 token
            Long lastSent = FORGOT_ACCOUNT_COOLDOWN.putIfAbsent(user.getId(), now);
            boolean inCooldown = false;
            if (lastSent != null) {
                if (now - lastSent < 60_000L) {
                    inCooldown = true;
                } else if (FORGOT_ACCOUNT_COOLDOWN.replace(user.getId(), lastSent, now)) {
                    inCooldown = false;
                } else {
                    inCooldown = true;
                }
            }
            if (!inCooldown) {
                String token = java.util.UUID.randomUUID().toString().replace("-", "");
                try {
                    // 作废旧未用 token，确保同一账号最多一个有效重置链接
                    jdbcTemplate.update("UPDATE password_reset_token SET used = TRUE WHERE user_id = ? AND used = FALSE",
                            user.getId());
                    jdbcTemplate.update(
                            "INSERT INTO password_reset_token (user_id, token, expires_at) VALUES (?, ?, NOW() + INTERVAL '30 minutes')",
                            user.getId(), token);
                    passwordResetMailer.sendResetLinkAsync(
                            user.getEmail(), publicUrl + "/reset-password?token=" + token);
                    writeAudit(user.getTenantId(), user.getId(), user.getUsername(),
                            "FORGOT_PASSWORD", user.getId(), "提交找回密码申请");
                } catch (Exception e) {
                    // 本地 token 落库失败仅记服务端日志，不向匿名调用方泄露任何差异
                }
            }
        }
        return ApiResponse.ok(Map.of("message", FORGOT_UNIFIED_MESSAGE));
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
    public ApiResponse<Void> resetPassword(@Valid @RequestBody ResetPasswordReq req) {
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
        FORGOT_ACCOUNT_COOLDOWN.remove(userId);
        SysUser resetUser = userMapper.selectById(userId);
        writeAudit(resetUser != null ? resetUser.getTenantId() : null,
                userId, resetUser != null ? resetUser.getUsername() : "user-" + userId,
                "PASSWORD_RESET", userId, "通过找回流程重置密码成功");
        return ApiResponse.ok(null);
    }

    /** 个人中心：注销账号（需密码与用户名二次验证，事务内清理个人数据） */
    @DeleteMapping("/account")
    @org.springframework.transaction.annotation.Transactional
    public ApiResponse<Void> deleteAccount(@Valid @RequestBody DeleteAccountReq body,
                                           HttpServletRequest request, HttpServletResponse response) {
        if (ApiKeyAuthFilter.isApiKeyAuth(request)) {
            throw new BizException(403, "API Key 凭证不能用于注销账号");
        }
        Long userId = TenantContext.getUserId();
        Long tenantId = TenantContext.getTenantId();
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null || userId == null) {
            throw new BizException(401, "请先登录");
        }
        if ("admin".equalsIgnoreCase(principal.getRole())) {
            throw new BizException(400, "管理员账号不允许自助注销");
        }
        SysUser current = userMapper.selectById(userId);
        if (current == null) {
            throw new BizException(404, "账号不存在");
        }
        if (!passwordEncoder.matches(body.getPassword(), current.getPasswordHash())) {
            throw new BizException(400, "密码不正确，无法注销账号");
        }
        if (!current.getUsername().equals(body.getConfirmUsername().trim())) {
            throw new BizException(400, "确认用户名与当前账号不一致");
        }
        Long memberCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, tenantId);
        boolean lastMember = memberCount == null || memberCount <= 1;
        if (!lastMember && "OWNER".equalsIgnoreCase(current.getTenantRole())) {
            throw new BizException(400, "你是团队所有者，请先在团队页转移所有权后再注销账号");
        }
        writeAudit(tenantId, userId, current.getUsername(), "ACCOUNT_DELETE", userId,
                "注销个人账号（用户名：「" + current.getUsername() + "」）");

        jdbcTemplate.update(
                "DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE user_id = ?)", userId);
        jdbcTemplate.update("DELETE FROM conversation WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM chat_message WHERE session_id IN "
                + "(SELECT id FROM chat_session WHERE user_id = ?)", userId);
        jdbcTemplate.update("DELETE FROM chat_session WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM kb_upload_session WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM api_key WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM rag_trace WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM rag_eval WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM rag_eval_batch_item WHERE batch_id IN "
                + "(SELECT id FROM rag_eval_batch WHERE user_id = ?)", userId);
        jdbcTemplate.update("DELETE FROM rag_eval_batch WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM sys_session WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM password_reset_token WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM conversation_folder WHERE user_id = ?", userId);
        if (lastMember) {
            jdbcTemplate.update("DELETE FROM kb_chunk WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM kb_document WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM kb_upload_session WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM knowledge_base WHERE tenant_id = ? AND owner_id = ?", tenantId, userId);
            jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM tenant_invite WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM conversation_folder WHERE tenant_id = ? AND user_id = ?", tenantId, userId);
        }
        jdbcTemplate.update("DELETE FROM sys_user WHERE id = ?", userId);
        clearAuthCookie(request, response);
        return ApiResponse.ok(null);
    }

    private SysUser findByUsernameIgnoreCase(String username) {
        return userMapper.selectOne(new LambdaQueryWrapper<SysUser>()
                .apply("LOWER(username) = LOWER({0})", username).last("LIMIT 1"));
    }

    private void writeAudit(Long tenantId, Long actorId, String actorName,
                            String action, Object targetId, String detail) {
        if (auditService != null) {
            auditService.logAs(tenantId, actorId, actorName != null ? actorName : "anonymous",
                    action, "USER", targetId, detail);
        }
    }

    /** 用户名统一白名单校验（注册/改名等写入入口共用） */
    public static void validateUsername(String username) {
        if (username == null || username.isBlank() || !username.matches(USERNAME_REGEX)) {
            throw new BizException(400,
                    "用户名仅支持中英文、数字、下划线、点与短横线（2-32 个字符），不能包含空格或特殊字符");
        }
    }

    /** 注册/改密码强度校验：6~128 位且同时包含字母与数字 */
    public static void validatePasswordStrength(String password) {
        if (password == null || password.length() < AuthRules.MIN_PASSWORD_LENGTH
                || password.length() > AuthRules.MAX_PASSWORD_LENGTH) {
            throw new BizException(400, "密码需为 6~128 个字符，且同时包含字母和数字");
        }
        boolean hasLetter = password.chars().anyMatch(Character::isLetter);
        boolean hasDigit = password.chars().anyMatch(Character::isDigit);
        if (!hasLetter || !hasDigit) {
            throw new BizException(400, "密码需为 6~128 个字符，且同时包含字母和数字");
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
