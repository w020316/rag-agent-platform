package com.ragagent.auth;

import com.ragagent.common.BizException;
import com.ragagent.common.GlobalExceptionHandler;
import com.ragagent.security.JwtAuthFilter;
import com.ragagent.security.JwtTokenProvider;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P2-2：修改密码禁止新旧密码相同，并撤销除当前会话外的其他设备会话（JwtAuthFilter 联动校验）。
 */
class AuthPasswordChangeSessionTest {

    private final SysUserMapper userMapper = mock(SysUserMapper.class);
    private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
    private final JwtTokenProvider jwtTokenProvider =
            new JwtTokenProvider("test-secret-key-must-be-at-least-32-bytes-long-1234567890", 3600_000L);
    private final JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private AuthController newController() {
        return new AuthController(userMapper, passwordEncoder, jwtTokenProvider,
                mock(LoginAttemptService.class), jdbcTemplate,
                mock(org.springframework.beans.factory.ObjectProvider.class), mock(PasswordResetMailer.class));
    }

    private SysUser user(String rawPassword) {
        SysUser u = new SysUser();
        u.setId(7L);
        u.setTenantId(7L);
        u.setUsername("alice");
        u.setRole("user");
        u.setTenantRole("OWNER");
        u.setDisabled(false);
        u.setPasswordHash(passwordEncoder.encode(rawPassword));
        return u;
    }

    @Test
    void sameOldAndNewPasswordShouldFail400WithoutUpdating() {
        SysUser u = user("OldPass123");
        when(userMapper.selectById(7L)).thenReturn(u);
        TenantContext.set(new TenantContext.UserPrincipal(7L, 7L, "alice", "user", "OWNER"));
        AuthController.ChangePasswordReq req = new AuthController.ChangePasswordReq();
        req.setOldPassword("OldPass123");
        req.setNewPassword("OldPass123");

        BizException ex = assertThrows(BizException.class,
                () -> newController().changePassword(req, new MockHttpServletRequest()));
        assertEquals(400, ex.getCode());
        assertTrue(ex.getMessage().contains("不能与原密码相同"));
        verify(userMapper, never()).updateById(any(SysUser.class));
        verify(jdbcTemplate, never()).update(contains("UPDATE sys_session"), any(Object[].class));
    }

    @Test
    void changePasswordViaHttpShouldRevokeOnlyOtherSessionsAndJwtFilterRejectsRevokedToken() throws Exception {
        String jti1 = "jti-device-one";
        String jti2 = "jti-device-two";
        String token1 = jwtTokenProvider.generateToken(7L, 7L, "alice", "user", "OWNER", jti1);
        String token2 = jwtTokenProvider.generateToken(7L, 7L, "alice", "user", "OWNER", jti2);

        SysUser u = user("OldPass123");
        when(userMapper.selectById(7L)).thenReturn(u);
        when(userMapper.updateById(any(SysUser.class))).thenAnswer(inv -> {
            SysUser patch = inv.getArgument(0);
            u.setPasswordHash(patch.getPasswordHash());
            return 1;
        });

        Set<String> revokedJtis = new HashSet<>();
        // 模拟 sys_session：revoked 查询基于内存 revokedJtis；改密 UPDATE 撤销除当前 jti 外的全部会话
        when(jdbcTemplate.queryForObject(anyString(), eq(Boolean.class), any(Object[].class))).thenAnswer(inv -> {
            String sql = inv.getArgument(0);
            Object jtiArg = inv.getArgument(2);
            if (sql.contains("FROM sys_session") && revokedJtis.contains(String.valueOf(jtiArg))) {
                return Boolean.TRUE;
            }
            throw new EmptyResultDataAccessException(1);
        });
        when(jdbcTemplate.update(anyString(), any(Object[].class))).thenAnswer(inv -> {
            String sql = inv.getArgument(0);
            Object[] args = inv.getArguments();
            if (sql.contains("UPDATE sys_session SET revoked = TRUE")) {
                if (args.length >= 2 && args[1] != null) {
                    String keepJti = String.valueOf(args[1]);
                    int n = 0;
                    if (revokedJtis.add(jti2) && !keepJti.equals(jti2)) n++;
                    return n;
                }
                revokedJtis.add(jti2);
                return 1;
            }
            return 1;
        });

        JwtAuthFilter jwtFilter = new JwtAuthFilter(jwtTokenProvider, userMapper, jdbcTemplate);
        assertTrue(jwtPasses(jwtFilter, token1), "改密前 vt1 可用");
        assertTrue(jwtPasses(jwtFilter, token2), "改密前 vt2 可用");

        TenantContext.set(new TenantContext.UserPrincipal(7L, 7L, "alice", "user", "OWNER"));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(newController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
        mvc.perform(put("/api/auth/password")
                        .header("Authorization", "Bearer " + token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"oldPassword\":\"OldPass123\",\"newPassword\":\"NewPass456\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revokedOtherSessions").value(1));

        assertTrue(jwtPasses(jwtFilter, token1), "改密后当前设备 vt1 必须保持在线");
        assertFalse(jwtPasses(jwtFilter, token2), "改密后其他设备 vt2 必须立即 401 失效");

        // 同密通过 HTTP 返回 400 与明确中文文案
        TenantContext.set(new TenantContext.UserPrincipal(7L, 7L, "alice", "user", "OWNER"));
        mvc.perform(put("/api/auth/password")
                        .header("Authorization", "Bearer " + token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"oldPassword\":\"NewPass456\",\"newPassword\":\"NewPass456\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("不能与原密码相同")));
    }

    private boolean jwtPasses(JwtAuthFilter filter, String token) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/auth/me");
        req.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicInteger chainStatus = new AtomicInteger(0);
        filter.doFilter(req, res, (q, s) -> chainStatus.set(200));
        TenantContext.clear();
        return chainStatus.get() == 200 && res.getStatus() == 200;
    }
}
