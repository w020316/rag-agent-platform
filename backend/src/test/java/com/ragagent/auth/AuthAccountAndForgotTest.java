package com.ragagent.auth;

import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.observability.AuditService;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AuthAccountAndForgotTest {

    private SysUserMapper userMapper;
    private PasswordEncoder passwordEncoder;
    private JdbcTemplate jdbcTemplate;
    private PasswordResetMailer mailer;
    private AuditService auditService;
    private AuthController controller;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        userMapper = mock(SysUserMapper.class);
        passwordEncoder = mock(PasswordEncoder.class);
        jdbcTemplate = mock(JdbcTemplate.class);
        mailer = mock(PasswordResetMailer.class);
        auditService = mock(AuditService.class);
        ObjectProvider<JavaMailSender> mailProvider = mock(ObjectProvider.class);
        controller = new AuthController(userMapper, passwordEncoder, mock(com.ragagent.security.JwtTokenProvider.class),
                mock(LoginAttemptService.class), jdbcTemplate, mailProvider, mailer);
        org.springframework.test.util.ReflectionTestUtils.setField(controller, "auditService", auditService);
        org.springframework.test.util.ReflectionTestUtils.setField(controller, "publicUrl", "https://local.test");
        TenantContext.set(new TenantContext.UserPrincipal(20L, 10L, "Alice", "user", "MEMBER"));
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private SysUser currentUser() {
        SysUser u = new SysUser();
        u.setId(20L);
        u.setTenantId(10L);
        u.setUsername("Alice");
        u.setPasswordHash("$2a$10$hash");
        u.setRole("user");
        u.setTenantRole("MEMBER");
        return u;
    }

    private AuthController.DeleteAccountReq deleteReq(String password, String confirm) {
        AuthController.DeleteAccountReq r = new AuthController.DeleteAccountReq();
        r.setPassword(password);
        r.setConfirmUsername(confirm);
        return r;
    }

    @Test
    void deleteAccountShouldRejectApiKeyWrongPasswordCaseMismatchAndAdmin() {
        MockHttpServletRequest apiKeyReq = new MockHttpServletRequest();
        apiKeyReq.setAttribute("nexusrag.auth.type", "api_key");
        BizException ex = assertThrows(BizException.class, () -> controller.deleteAccount(
                deleteReq("secret123", "Alice"), apiKeyReq, new MockHttpServletResponse()));
        assertEquals(403, ex.getCode());
        verifyNoInteractions(passwordEncoder);

        SysUser u = currentUser();
        when(userMapper.selectById(20L)).thenReturn(u);
        MockHttpServletRequest normalReq = new MockHttpServletRequest();

        when(passwordEncoder.matches("wrong", u.getPasswordHash())).thenReturn(false);
        BizException wrongPw = assertThrows(BizException.class, () -> controller.deleteAccount(
                deleteReq("wrong", "Alice"), normalReq, new MockHttpServletResponse()));
        assertEquals(400, wrongPw.getCode());

        when(passwordEncoder.matches("secret123", u.getPasswordHash())).thenReturn(true);
        BizException caseMismatch = assertThrows(BizException.class, () -> controller.deleteAccount(
                deleteReq("secret123", "alice"), normalReq, new MockHttpServletResponse()));
        assertEquals(400, caseMismatch.getCode());

        TenantContext.set(new TenantContext.UserPrincipal(20L, 10L, "Alice", "admin", "OWNER"));
        BizException adminEx = assertThrows(BizException.class, () -> controller.deleteAccount(
                deleteReq("secret123", "Alice"), normalReq, new MockHttpServletResponse()));
        assertEquals(400, adminEx.getCode());

        verify(jdbcTemplate, never()).update(startsWith("DELETE FROM sys_user"), any(Object[].class));
    }

    @Test
    void deleteAccountShouldProtectMultiMemberOwnerAndCleanOwnDataForMember() {
        SysUser u = currentUser();
        when(userMapper.selectById(20L)).thenReturn(u);
        when(passwordEncoder.matches(eq("secret123"), anyString())).thenReturn(true);
        MockHttpServletRequest req = new MockHttpServletRequest();

        // 多成员团队 OWNER 不可直接注销
        u.setTenantRole("OWNER");
        when(jdbcTemplate.queryForObject(contains("COUNT(*) FROM sys_user WHERE tenant_id"),
                eq(Long.class), any(Object[].class))).thenReturn(3L);
        BizException ownerEx = assertThrows(BizException.class, () -> controller.deleteAccount(
                deleteReq("secret123", "Alice"), req, new MockHttpServletResponse()));
        assertEquals(400, ownerEx.getCode());

        // 普通成员在多成员团队中注销：清理本人数据与文件夹，但不清共享 KB 数据
        u.setTenantRole("MEMBER");
        ApiResponse<Void> ok = controller.deleteAccount(deleteReq("secret123", "Alice"), req, new MockHttpServletResponse());
        assertEquals(200, ok.getCode());

        verify(jdbcTemplate).update(eq("DELETE FROM sys_user WHERE id = ?"), any(Object[].class));
        verify(jdbcTemplate).update(startsWith("DELETE FROM conversation_folder WHERE user_id"), any(Object[].class));
        verify(jdbcTemplate, never()).update(startsWith("DELETE FROM kb_chunk"), any(Object[].class));
        verify(jdbcTemplate, never()).update(startsWith("DELETE FROM knowledge_base"), any(Object[].class));
        assertNotNull(respHeaderSetCookieCleared(req));
    }

    @Test
    void myAuditLogsShouldForceOwnActorAndValidateActionParam() {
        when(jdbcTemplate.queryForObject(startsWith("SELECT COUNT(*) FROM audit_log"),
                eq(Long.class), any(Object[].class))).thenReturn(0L);
        when(jdbcTemplate.query(contains("SELECT id, action, target_type"),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<Map<String, Object>>>any(),
                any(Object[].class))).thenReturn(List.of());

        controller.myAuditLogs(1, 20, "EVAL_*", null, null);
        verify(jdbcTemplate).queryForObject(contains("WHERE actor_id = ?"), eq(Long.class), any(Object[].class));

        BizException bad = assertThrows(BizException.class, () ->
                controller.myAuditLogs(1, 20, "drop table; --", null, null));
        assertEquals(400, bad.getCode());
    }

    @Test
    void forgotPasswordShouldReturnIdenticalBodyAcrossAllBranchesAndRespect60sCooldown() {
        SysUser withEmail = new SysUser();
        withEmail.setId(31L);
        withEmail.setTenantId(31L);
        withEmail.setUsername("bob");
        withEmail.setEmail("bob@example.com");
        withEmail.setPasswordHash("$2a$10$hash");

        SysUser noEmail = new SysUser();
        noEmail.setId(32L);
        noEmail.setUsername("nobody");
        noEmail.setEmail(null);

        AuthController.ForgotPasswordReq req = new AuthController.ForgotPasswordReq();

        // 1) 账号不存在
        when(userMapper.selectOne(any())).thenReturn(null);
        req.setAccount("ghost-user");
        ApiResponse<Map<String, Object>> r1 = controller.forgotPassword(req);

        // 2) 账号存在但无邮箱
        when(userMapper.selectOne(any())).thenReturn(noEmail);
        req.setAccount("nobody");
        ApiResponse<Map<String, Object>> r2 = controller.forgotPassword(req);

        // 3) 正常存在且已绑定邮箱（投递异步提交）
        when(userMapper.selectOne(any())).thenReturn(withEmail);
        req.setAccount("bob");
        ApiResponse<Map<String, Object>> r3 = controller.forgotPassword(req);

        // 4) 60 秒冷却期内再次提交同一账号
        ApiResponse<Map<String, Object>> r4 = controller.forgotPassword(req);

        assertEquals(r1.getData(), r2.getData());
        assertEquals(r1.getData(), r3.getData());
        assertEquals(r1.getData(), r4.getData());
        assertEquals(200, r3.getCode());
        verify(mailer, times(1)).sendResetLinkAsync(eq("bob@example.com"), anyString());
        // 每次请求都执行统一 BCrypt 抹平时序（4 次请求 + 可能的上一次测试残留冷却独立 userId）
        verify(passwordEncoder, atLeast(4)).matches(anyString(), anyString());
        verify(mailer, never()).deliverNow(anyString(), anyString());
    }

    @Test
    void mailerClassificationShouldOnlyTripCircuitOnConsecutiveChannelFailures() {
        MailAvailability.reset();
        try {
            assertTrue(PasswordResetMailer.isChannelFailure(new java.net.ConnectException("refused")));
            assertTrue(PasswordResetMailer.isChannelFailure(new java.net.SocketTimeoutException("timeout")));
            assertTrue(PasswordResetMailer.isChannelFailure(new org.springframework.mail.MailAuthenticationException("bad auth")));
            assertFalse(PasswordResetMailer.isChannelFailure(
                    new org.springframework.mail.MailSendException("rejected",
                            new jakarta.mail.SendFailedException("550 mailbox unavailable"))));

            MailAvailability.recordChannelFailure();
            assertTrue(MailAvailability.isAvailable(), "第 1 次通道故障不应熔断");
            MailAvailability.recordChannelFailure();
            assertTrue(MailAvailability.isAvailable(), "第 2 次通道故障不应熔断");
            MailAvailability.recordChannelFailure();
            assertFalse(MailAvailability.isAvailable(), "连续第 3 次通道故障必须熔断");

            MailAvailability.markSuccess();
            assertTrue(MailAvailability.isAvailable(), "一次成功投递后必须恢复可用");
            assertEquals(0L, MailAvailability.cooldownRemainingSeconds());
            assertEquals("al***@example.com", invokeMaskEmail("alice@example.com"));
            assertFalse(invokeMaskEmail("alice@example.com").contains("alice"));
        } finally {
            MailAvailability.reset();
        }
    }

    private String respHeaderSetCookieCleared(MockHttpServletRequest req) {
        MockHttpServletResponse res = new MockHttpServletResponse();
        controller.deleteAccount(deleteReq("secret123", "Alice"), req, res);
        return res.getHeader("Set-Cookie");
    }

    private String invokeMaskEmail(String email) {
        return org.springframework.test.util.ReflectionTestUtils.invokeMethod(PasswordResetMailer.class, "maskEmail", email);
    }
}
