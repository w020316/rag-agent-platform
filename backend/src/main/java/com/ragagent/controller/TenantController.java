package com.ragagent.controller;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.observability.AuditService;
import com.ragagent.security.TenantContext;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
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
@Slf4j
@Tag(name = "团队协作", description = "租户成员、成员档案与邀请管理")
@RestController
@RequestMapping("/api/tenant")
@RequiredArgsConstructor
public class TenantController {

    private final SysUserMapper userMapper;
    private final JdbcTemplate jdbcTemplate;
    private final AuditService auditService;
    /** 邮件服务（可选）：配置 spring.mail.* 后可用于直发邀请邮件（缺失功能 #1） */
    private final org.springframework.beans.factory.ObjectProvider<org.springframework.mail.javamail.JavaMailSender> mailSenderProvider;
    private final org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ragagent.auth.PasswordResetMailer passwordResetMailer;

    @org.springframework.beans.factory.annotation.Value("${spring.mail.host:}")
    private String mailHost;

    @org.springframework.beans.factory.annotation.Value("${app.public-url:https://nexusrag-app.onrender.com}")
    private String publicUrl;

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

    /** 当前租户成员列表：支持搜索与分页，并附带成员个人用量（会话数/消息数）与部门/备注档案 */
    @Operation(summary = "团队成员列表", description = "返回成员数组分页（含 department、note 档案字段），支持 q 关键字与 department 筛选")
    @GetMapping("/members")
    public ApiResponse<Map<String, Object>> members(@RequestParam(required = false) String q,
                                                    @RequestParam(required = false) String department,
                                                    @RequestParam(required = false) Integer page,
                                                    @RequestParam(required = false) Integer size) {
        Long tenantId = TenantContext.getTenantId();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 100);
        String keyword = q != null ? q.trim() : "";
        String departmentFilter = department != null ? department.trim() : "";
        String where = " WHERE u.tenant_id = ?";
        java.util.List<Object> countArgs = new java.util.ArrayList<>();
        countArgs.add(tenantId);
        if (!keyword.isEmpty()) {
            where += " AND (u.username ILIKE ? OR u.email ILIKE ? OR u.nickname ILIKE ? OR u.department ILIKE ?)";
            countArgs.add("%" + keyword + "%");
            countArgs.add("%" + keyword + "%");
            countArgs.add("%" + keyword + "%");
            countArgs.add("%" + keyword + "%");
        }
        if (!departmentFilter.isEmpty()) {
            where += " AND u.department = ?";
            countArgs.add(departmentFilter);
        }
        Long total = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user u" + where, Long.class, countArgs.toArray());
        java.util.List<Object> args = new java.util.ArrayList<>(countArgs);
        args.add(pageSize);
        args.add((currentPage - 1) * pageSize);
        List<Map<String, Object>> members = jdbcTemplate.query(
                "SELECT u.id, u.username, u.nickname, u.avatar, u.email, u.role, u.tenant_role, u.disabled, "
                        + "u.department, u.note, u.created_at, u.last_login_at, "
                        + "(SELECT COUNT(*) FROM conversation c WHERE c.user_id = u.id) AS conv_count, "
                        + "(SELECT COUNT(*) FROM message m JOIN conversation c ON c.id = m.conversation_id "
                        + " WHERE c.user_id = u.id) AS msg_count "
                        + "FROM sys_user u" + where + " ORDER BY u.id ASC LIMIT ? OFFSET ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("username", rs.getString("username"));
                    m.put("nickname", rs.getString("nickname"));
                    m.put("avatar", rs.getString("avatar") != null ? rs.getString("avatar") : "robot");
                    m.put("email", rs.getString("email"));
                    m.put("role", rs.getString("role"));
                    m.put("tenantRole", rs.getString("tenant_role"));
                    m.put("disabled", rs.getBoolean("disabled"));
                    m.put("department", rs.getString("department"));
                    m.put("note", rs.getString("note"));
                    m.put("conversationCount", rs.getLong("conv_count"));
                    m.put("messageCount", rs.getLong("msg_count"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    m.put("lastLoginAt", rs.getTimestamp("last_login_at") != null
                            ? rs.getTimestamp("last_login_at").toLocalDateTime().toString() : null);
                    return m;
                }, args.toArray());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", members);
        data.put("total", total != null ? total : 0L);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    @Data
    public static class CreateInviteReq {
        /** 被邀请人加入后的租户角色：MEMBER / VIEWER / ADMIN */
        private String role = "MEMBER";
        /** 有效期（小时），默认 24，最大 168 */
        private Integer expiresInHours = 24;
        /** 邀请备注与部门（用于团队标识与入职引导） */
        private String note;
        private String department;
        /** 被邀请人邮箱（可选）：邮件服务已配置时直发邀请邮件，否则仍走链接分享 */
        private String email;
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
        int hours = req != null && req.getExpiresInHours() != null ? req.getExpiresInHours() : 24;
        if (hours < 1 || hours > 168) {
            throw new BizException(400, "邀请有效期需在 1 到 168 小时之间，当前值：" + hours);
        }
        String code = randomCode();
        String note = req != null && req.getNote() != null ? req.getNote().trim() : null;
        String department = req != null && req.getDepartment() != null ? req.getDepartment().trim() : null;
        String email = req != null && req.getEmail() != null ? req.getEmail().trim() : null;
        if (email != null && !email.isEmpty()) {
            com.ragagent.auth.AuthController.validateEmail(email);
        } else {
            email = null;
        }
        Long id = jdbcTemplate.queryForObject(
                "INSERT INTO tenant_invite (tenant_id, code, role, created_by, expires_at, note, department, email) "
                        + "VALUES (?, ?, ?, ?, NOW() + (? || ' hours')::interval, ?, ?, ?) RETURNING id",
                Long.class,
                TenantContext.getTenantId(), code, role, principal.getUserId(), String.valueOf(hours),
                note != null && !note.isEmpty() ? note : null,
                department != null && !department.isEmpty() ? department : null,
                email);
        auditService.log("TENANT_INVITE_CREATE", "TENANT_INVITE", id,
                "生成邀请码（角色 " + role + "，有效期 " + hours + " 小时）");

        // 邀请邮件改走有界线程池异步投递：接口立即返回邀请码与链接，不阻塞等待 SMTP 超时
        boolean emailSent = false;
        boolean emailQueued = false;
        String emailError = null;
        String emailNotice = null;
        var mailSender = mailSenderProvider.getIfAvailable();
        boolean mailConfigured = mailSender != null && mailHost != null && !mailHost.isBlank();
        boolean mailAvailable = com.ragagent.auth.MailAvailability.isUsable(mailConfigured);
        if (email != null) {
            if (mailConfigured && mailAvailable && passwordResetMailer != null) {
                String inviteLink = publicUrl + "/register?invite=" + code;
                String subject = "邀请加入 NexusRAG 团队";
                String body = "你好！\n\n"
                        + (note != null && !note.isEmpty() ? "备注：" + note + "\n" : "")
                        + "请通过以下链接注册并加入团队（邀请码 " + code + "，"
                        + role + " 角色，" + hours + " 小时内有效，一次性使用）：\n"
                        + inviteLink + "\n\n"
                        + "打开链接后邀请码会自动带入注册页，设置用户名密码即完成加入。";
                try {
                    passwordResetMailer.sendSimpleMailAsync(email, subject, body);
                    emailQueued = true;
                    emailNotice = "邀请邮件已提交异步投递，若未收到请复制邀请链接发送给成员";
                } catch (Exception e) {
                    log.warn("邀请邮件异步提交失败: {}", e.getMessage());
                    emailError = "邀请邮件提交失败，已生成邀请码，请复制邀请链接发送给成员";
                }
            } else if (mailConfigured) {
                emailError = "邮件服务当前暂不可用，已生成邀请码，请复制邀请链接发送给成员";
            } else {
                emailError = "当前未配置邮件服务，已生成邀请码，请复制邀请链接发送给成员";
            }
        }

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("code", code);
        data.put("role", role);
        data.put("expiresInHours", hours);
        data.put("note", note);
        data.put("department", department);
        data.put("email", email);
        data.put("emailSent", emailSent);
        data.put("emailQueued", emailQueued);
        data.put("emailError", emailError);
        data.put("emailNotice", emailNotice);
        data.put("mailConfigured", mailConfigured);
        data.put("mailAvailable", mailAvailable);
        return ApiResponse.ok(data);
    }

    /** 邮件服务状态：前端在邀请前即可提示是否支持邮件直发，默认引导复制邀请链接 */
    @GetMapping("/mail-status")
    public ApiResponse<Map<String, Object>> mailStatus() {
        requireManager();
        var mailSender = mailSenderProvider.getIfAvailable();
        boolean configured = mailSender != null && mailHost != null && !mailHost.isBlank();
        boolean available = com.ragagent.auth.MailAvailability.isUsable(configured);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("configured", configured);
        data.put("available", available);
        data.put("message", !configured
                ? "当前未配置邮件服务，邀请将生成邀请链接，请复制链接发送给成员"
                : !available
                ? "邮件服务当前暂不可用，邀请将生成邀请链接，请复制链接发送给成员"
                : "邮件服务可用，填写邮箱后将尝试直发邀请邮件");
        return ApiResponse.ok(data);
    }

    /** 有效邀请码列表 */
    @GetMapping("/invites")
    public ApiResponse<List<Map<String, Object>>> invites() {
        requireManager();
        List<Map<String, Object>> invites = jdbcTemplate.query(
                "SELECT id, code, role, created_at, expires_at, note, department, email FROM tenant_invite "
                        + "WHERE tenant_id = ? AND used_by IS NULL AND revoked = FALSE AND expires_at > NOW() ORDER BY id DESC",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("code", rs.getString("code"));
                    m.put("role", rs.getString("role"));
                    m.put("note", rs.getString("note"));
                    m.put("department", rs.getString("department"));
                    m.put("email", rs.getString("email"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    m.put("expiresAt", rs.getTimestamp("expires_at") != null
                            ? rs.getTimestamp("expires_at").toLocalDateTime().toString() : null);
                    return m;
                }, TenantContext.getTenantId());
        return ApiResponse.ok(invites);
    }

    /** 撤销邀请码（MF-5：软撤销保留历史，状态为 REVOKED，不再物理删除） */
    @Operation(summary = "撤销邀请码", description = "将未使用的邀请标记为 REVOKED，保留在邀请历史中")
    @DeleteMapping("/invites/{id}")
    public ApiResponse<Void> revokeInvite(@PathVariable Long id) {
        requireManager();
        int updated = jdbcTemplate.update(
                "UPDATE tenant_invite SET revoked = TRUE, revoked_at = NOW() "
                        + "WHERE id = ? AND tenant_id = ? AND used_by IS NULL AND revoked = FALSE",
                id, TenantContext.getTenantId());
        if (updated == 0) {
            throw new BizException(404, "邀请不存在、已被使用或已撤销");
        }
        auditService.log("TENANT_INVITE_REVOKE", "TENANT_INVITE", id, "撤销邀请码");
        return ApiResponse.ok(null);
    }

    @Operation(summary = "邀请历史", description = "返回当前租户全部邀请（PENDING/USED/REVOKED/EXPIRED），按创建倒序")
    @GetMapping("/invites/history")
    public ApiResponse<List<Map<String, Object>>> inviteHistory(@RequestParam(required = false) Integer limit) {
        requireManager();
        int pageSize = limit == null ? 200 : Math.min(Math.max(limit, 1), 500);
        List<Map<String, Object>> history = jdbcTemplate.query(
                "SELECT id, email, code, role, department, note, created_at, expires_at, used_at, "
                        + "CASE WHEN used_by IS NOT NULL OR used_at IS NOT NULL THEN 'USED' "
                        + "WHEN revoked = TRUE THEN 'REVOKED' "
                        + "WHEN expires_at <= NOW() THEN 'EXPIRED' ELSE 'PENDING' END AS status "
                        + "FROM tenant_invite WHERE tenant_id = ? ORDER BY id DESC LIMIT ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("email", rs.getString("email"));
                    m.put("code", rs.getString("code"));
                    m.put("role", rs.getString("role"));
                    m.put("department", rs.getString("department"));
                    m.put("note", rs.getString("note"));
                    m.put("status", rs.getString("status"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    m.put("expiresAt", rs.getTimestamp("expires_at") != null
                            ? rs.getTimestamp("expires_at").toLocalDateTime().toString() : null);
                    m.put("usedAt", rs.getTimestamp("used_at") != null
                            ? rs.getTimestamp("used_at").toLocalDateTime().toString() : null);
                    return m;
                }, TenantContext.getTenantId(), pageSize);
        return ApiResponse.ok(history);
    }

    @Data
    public static class UpdateMemberProfileReq {
        /** 部门（≤64 字符）；不传表示不修改，传 null 或空串表示清除 */
        private com.fasterxml.jackson.databind.JsonNode department;
        /** 备注（≤255 字符）；不传表示不修改，传 null 或空串表示清除 */
        private com.fasterxml.jackson.databind.JsonNode note;
    }

    @Operation(summary = "更新成员档案", description = "租户所有者/管理员（OWNER/ADMIN）维护成员在本租户内的部门与备注")
    @PutMapping("/members/{userId}/profile")
    public ApiResponse<Map<String, Object>> updateMemberProfile(@PathVariable Long userId,
                                                                 @RequestBody UpdateMemberProfileReq req) {
        TenantContext.UserPrincipal principal = requireManager();
        if (req == null) {
            throw new BizException(400, "缺少档案参数");
        }
        SysUser target = userMapper.selectById(userId);
        if (target == null || !TenantContext.getTenantId().equals(target.getTenantId())) {
            throw new BizException(404, "成员不存在或不属于当前租户");
        }
        if ("OWNER".equalsIgnoreCase(target.getTenantRole()) && !principal.isTenantOwner()) {
            throw new BizException(403, "只有租户所有者可以修改所有者档案");
        }
        if ("ADMIN".equalsIgnoreCase(target.getTenantRole()) && !principal.isTenantOwner() && !principal.isAdmin()) {
            throw new BizException(403, "只有租户所有者可以修改管理员档案");
        }
        String dept = req.getDepartment() != null
                ? cleanProfileTextNode(req.getDepartment(), 64, "部门") : target.getDepartment();
        String note = req.getNote() != null
                ? cleanProfileTextNode(req.getNote(), 255, "备注") : target.getNote();
        jdbcTemplate.update("UPDATE sys_user SET department = ?, note = ? WHERE id = ? AND tenant_id = ?",
                dept, note, userId, TenantContext.getTenantId());
        auditService.log("TENANT_MEMBER_PROFILE", "USER", userId,
                "更新成员「" + target.getUsername() + "」的部门/备注档案");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", userId);
        data.put("username", target.getUsername());
        data.put("nickname", target.getNickname());
        data.put("avatar", target.getAvatar() != null ? target.getAvatar() : "robot");
        data.put("email", target.getEmail());
        data.put("role", target.getRole());
        data.put("tenantRole", target.getTenantRole());
        data.put("disabled", Boolean.TRUE.equals(target.getDisabled()));
        data.put("department", dept);
        data.put("note", note);
        return ApiResponse.ok(data);
    }

    private static String cleanProfileTextNode(com.fasterxml.jackson.databind.JsonNode node, int maxLen, String label) {
        if (node.isNull()) return null;
        if (!node.isTextual()) {
            throw new BizException(400, label + "必须是字符串或 null");
        }
        return cleanProfileText(node.asText(), maxLen, label);
    }

    private static String cleanProfileText(String raw, int maxLen, String label) {
        String v = raw.trim();
        if (v.isEmpty()) return null;
        if (v.length() > maxLen) {
            throw new BizException(400, label + "长度不能超过 " + maxLen + " 个字符");
        }
        return v;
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

    @Data
    public static class ResetMemberPasswordReq {
        private String newPassword;
    }

    /** 重置团队成员密码（租户所有者/管理员）：直接设置新密码并吊销该成员全部登录会话 */
    @PutMapping("/members/{id}/password")
    public ApiResponse<Void> resetMemberPassword(@PathVariable Long id,
                                                 @RequestBody ResetMemberPasswordReq req) {
        TenantContext.UserPrincipal principal = requireManager();
        String newPassword = req != null && req.getNewPassword() != null ? req.getNewPassword() : "";
        com.ragagent.auth.AuthController.validatePasswordStrength(newPassword);
        SysUser target = userMapper.selectById(id);
        if (target == null || !TenantContext.getTenantId().equals(target.getTenantId())) {
            throw new BizException(404, "成员不存在或不属于当前租户");
        }
        if ("admin".equalsIgnoreCase(target.getRole()) && !principal.isAdmin()) {
            throw new BizException(403, "仅平台超级管理员可以重置管理员账号密码");
        }
        if ("OWNER".equalsIgnoreCase(target.getTenantRole()) && !principal.isTenantOwner()) {
            throw new BizException(403, "只有租户所有者可以重置所有者密码");
        }
        if (id.equals(principal.getUserId())) {
            throw new BizException(400, "请前往个人中心修改自己的密码");
        }
        SysUser update = new SysUser();
        update.setId(id);
        update.setPasswordHash(passwordEncoder.encode(newPassword));
        userMapper.updateById(update);
        jdbcTemplate.update("UPDATE sys_session SET revoked = TRUE WHERE user_id = ?", id);
        auditService.log("TENANT_MEMBER_RESET_PASSWORD", "USER", id,
                "重置成员「" + target.getUsername() + "」的登录密码");
        return ApiResponse.ok(null);
    }

    /** 转让租户所有权（仅当前所有者）：目标成员成为 OWNER，当前所有者保留为 ADMIN */
    @PostMapping("/members/{id}/transfer-ownership")
    @Transactional
    public ApiResponse<Map<String, Object>> transferOwnership(@PathVariable Long id) {
        TenantContext.UserPrincipal principal = requireOwner();
        if (id.equals(principal.getUserId())) {
            throw new BizException(400, "不能将所有权转让给自己");
        }
        SysUser target = userMapper.selectById(id);
        if (target == null || !TenantContext.getTenantId().equals(target.getTenantId())) {
            throw new BizException(404, "成员不存在或不属于当前租户");
        }
        if (Boolean.TRUE.equals(target.getDisabled())) {
            throw new BizException(400, "不能将所有权转让给已禁用的成员");
        }
        SysUser newOwner = new SysUser();
        newOwner.setId(id);
        newOwner.setTenantRole("OWNER");
        userMapper.updateById(newOwner);
        SysUser oldOwner = new SysUser();
        oldOwner.setId(principal.getUserId());
        oldOwner.setTenantRole("ADMIN");
        userMapper.updateById(oldOwner);
        SysUser actor = userMapper.selectById(principal.getUserId());
        auditService.log("TENANT_OWNERSHIP_TRANSFER", "USER", id,
                "将租户所有权转让给成员「" + target.getUsername() + "」"
                        + (actor != null ? "（原所有者：" + actor.getUsername() + "）" : ""));
        return ApiResponse.ok(Map.of("id", id, "tenantRole", "OWNER"));
    }

    /** 退出当前团队（所有者需先转让所有权，最后一名成员不可退出），恢复为个人租户 */
    @PostMapping("/leave")
    @Transactional
    public ApiResponse<Map<String, Object>> leaveTeam() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        Long userId = principal.getUserId();
        Long tenantId = principal.getTenantId();
        SysUser self = userMapper.selectById(userId);
        if (self == null) {
            throw new BizException(404, "用户不存在");
        }
        Long memberCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, tenantId);
        if (memberCount == null || memberCount <= 1) {
            throw new BizException(400, "当前团队仅你一人，无需退出团队");
        }
        if ("OWNER".equalsIgnoreCase(self.getTenantRole())) {
            Long owners = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ? AND tenant_role = 'OWNER'",
                    Long.class, tenantId);
            if (owners == null || owners <= 1) {
                throw new BizException(400, "你是租户所有者，请先在「团队成员」页转让所有权后再退出团队");
            }
        }
        long newTenantId;
        if (!userId.equals(tenantId)) {
            newTenantId = userId;
            Long occupied = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ? AND id <> ?", Long.class, newTenantId, userId);
            if (occupied != null && occupied > 0) {
                newTenantId = nextAvailableTenantId();
            }
        } else {
            newTenantId = nextAvailableTenantId();
        }
        SysUser update = new SysUser();
        update.setId(userId);
        update.setTenantId(newTenantId);
        update.setTenantRole("OWNER");
        userMapper.updateById(update);
        jdbcTemplate.update("UPDATE sys_user SET department = NULL, note = NULL WHERE id = ?", userId);
        auditService.log("TENANT_LEAVE", "USER", userId,
                "用户「" + self.getUsername() + "」退出团队（租户 " + tenantId + "），恢复为个人租户 " + newTenantId);
        return ApiResponse.ok(Map.of("tenantId", newTenantId, "tenantRole", "OWNER"));
    }

    private long nextAvailableTenantId() {
        Long max = jdbcTemplate.queryForObject(
                "SELECT GREATEST(COALESCE((SELECT MAX(tenant_id) FROM sys_user), 0), "
                        + "COALESCE((SELECT MAX(id) FROM sys_user), 0))", Long.class);
        return (max != null ? max : 0L) + 1;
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
        jdbcTemplate.update("UPDATE sys_user SET department = NULL, note = NULL WHERE id = ?", id);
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
