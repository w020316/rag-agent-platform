package com.ragagent.controller;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.common.BizException;
import com.ragagent.common.GlobalExceptionHandler;
import com.ragagent.config.RuntimeConfigService;
import com.ragagent.observability.AuditService;
import com.ragagent.observability.MetricsService;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P3-9 配置数值严格类型校验 + MF-8 管理员新建/批量导入/详情接口。
 */
class AdminUserAndConfigTest {

    private final SysUserMapper userMapper = mock(SysUserMapper.class);
    private final JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
    private final PasswordEncoder passwordEncoder = mock(PasswordEncoder.class);
    private final AuditService auditService = mock(AuditService.class);
    private final RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);

    private AdminController controller;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        controller = new AdminController(userMapper, jdbcTemplate, passwordEncoder, auditService,
                mock(MetricsService.class), runtimeConfig);
        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        TenantContext.set(new TenantContext.UserPrincipal(1L, 1L, "root", "admin", "OWNER"));
        when(passwordEncoder.encode(anyString())).thenAnswer(inv -> "enc:" + inv.getArgument(0));
        when(userMapper.selectCount(any())).thenReturn(0L);
        lenient().when(jdbcTemplate.queryForObject(anyString(), eq(Long.class), any(Object[].class))).thenReturn(0L);
        lenient().when(runtimeConfig.getMinScore()).thenReturn(0.5);
        lenient().when(runtimeConfig.getRateLimitPerMinute()).thenReturn(30);
        lenient().when(runtimeConfig.getTraceRetentionDays()).thenReturn(30);
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    @Test
    void configStringNumbersMustReturn400WithoutWritingAndRealNumbersPass() throws Exception {
        mvc.perform(put("/api/admin/config").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"minScore\":\"0.5\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("JSON Number")));

        mvc.perform(put("/api/admin/config").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"minScore\":0.5,\"rateLimitPerMinute\":\"60\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/admin/config").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"traceRetentionDays\":\"30\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/admin/config").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"minScore\":\"1.5\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("JSON Number")));

        // 任一字段类型非法时不得写入其他合法字段，避免半更新污染配置
        verify(runtimeConfig, never()).set(anyString(), anyString());

        // 数值类型正常通过并保存
        mvc.perform(put("/api/admin/config").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"minScore\":0.5,\"rateLimitPerMinute\":60,\"traceRetentionDays\":14}"))
                .andExpect(status().isOk());
        verify(runtimeConfig).set(RuntimeConfigService.KEY_MIN_SCORE, "0.5");
        verify(runtimeConfig).set(RuntimeConfigService.KEY_RATE_LIMIT, "60");
        verify(runtimeConfig).set(RuntimeConfigService.KEY_TRACE_RETENTION, "14");

        // 原有范围校验仍生效
        mvc.perform(put("/api/admin/config").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"minScore\":1.5}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("0 到 1")));
        mvc.perform(put("/api/admin/config").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rateLimitPerMinute\":0}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void nonAdminCannotCreateOrImportOrViewUserDetail() throws Exception {
        TenantContext.set(new TenantContext.UserPrincipal(2L, 2L, "u2", "user", "OWNER"));
        mvc.perform(post("/api/admin/users").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"newuser1\",\"password\":\"Abc12345\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/users/batch-import").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"users\":[{\"username\":\"newuser1\",\"password\":\"Abc12345\"}]}"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/users/2"))
                .andExpect(status().isForbidden());
    }

    @Test
    void createUserShouldValidateUsernamePasswordRoleAndDuplicate() throws Exception {
        when(userMapper.insert(any(SysUser.class))).thenAnswer(inv -> {
            SysUser u = inv.getArgument(0);
            u.setId(101L);
            return 1;
        });
        mvc.perform(post("/api/admin/users").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"  Bob_01 \",\"password\":\"Secret123\",\"email\":\"bob@example.com\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(101))
                .andExpect(jsonPath("$.data.username").value("Bob_01"))
                .andExpect(jsonPath("$.data.role").value("user"))
                .andExpect(jsonPath("$.data.tenantId").value(101))
                .andExpect(jsonPath("$.data.passwordHash").doesNotExist());
        verify(passwordEncoder).encode("Secret123");
        verify(auditService).log(eq("USER_CREATE"), eq("USER"), eq(101L), anyString());

        // 弱密码
        mvc.perform(post("/api/admin/users").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"weakpwd1\",\"password\":\"abcdef\"}"))
                .andExpect(status().isBadRequest());
        // 非法角色
        mvc.perform(post("/api/admin/users").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"badrole1\",\"password\":\"Abc12345\",\"role\":\"superadmin\"}"))
                .andExpect(status().isBadRequest());
        // 重名（忽略大小写）
        when(userMapper.selectCount(any())).thenReturn(1L);
        mvc.perform(post("/api/admin/users").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"BOB_01\",\"password\":\"Abc12345\"}"))
                .andExpect(status().isConflict());
    }

    @Test
    void batchImportShouldCommitSuccessesAndReportPerRowFailuresWithoutRollback() throws Exception {
        AtomicLong seq = new AtomicLong(500);
        when(userMapper.insert(any(SysUser.class))).thenAnswer(inv -> {
            SysUser u = inv.getArgument(0);
            if ("dupuser".equalsIgnoreCase(u.getUsername())) {
                throw new org.springframework.dao.DuplicateKeyException("uk_username");
            }
            u.setId(seq.incrementAndGet());
            return 1;
        });

        String body = "{\"users\":["
                + "{\"username\":\"goodone\",\"password\":\"Abc12345\"},"
                + "{\"username\":\"weakpwd\",\"password\":\"abc\"},"
                + "{\"username\":\"dupuser\",\"password\":\"Abc12345\"},"
                + "{\"username\":\"goodtwo\",\"password\":\"Abc12345\",\"role\":\"user\"}"
                + "]}";
        mvc.perform(post("/api/admin/users/batch-import").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.created").value(2))
                .andExpect(jsonPath("$.data.failed.length()").value(2))
                .andExpect(jsonPath("$.data.failed[0].username").value("weakpwd"))
                .andExpect(jsonPath("$.data.failed[0].reason").isNotEmpty())
                .andExpect(jsonPath("$.data.failed[1].username").value("dupuser"))
                .andExpect(jsonPath("$.data.failed[1].reason").value(org.hamcrest.Matchers.containsString("已存在")));

        // weakpwd 在密码强度校验阶段即被拒（不入库），goodone/dupuser/goodtwo 共 3 次尝试 insert
        verify(userMapper, times(3)).insert(any(SysUser.class));
        verify(auditService).log(eq("USER_BATCH_IMPORT"), eq("USER"), eq("batch-import"), anyString());

        // 单批上限 200 与空列表校验
        mvc.perform(post("/api/admin/users/batch-import").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"users\":[]}"))
                .andExpect(status().isBadRequest());
        List<Map<String, String>> over = new ArrayList<>();
        for (int i = 0; i < 201; i++) {
            over.add(Map.of("username", "u" + i, "password", "Abc12345"));
        }
        String overBody = new com.fasterxml.jackson.databind.ObjectMapper()
                .writeValueAsString(Map.of("users", over));
        mvc.perform(post("/api/admin/users/batch-import").contentType(MediaType.APPLICATION_JSON).content(overBody))
                .andExpect(status().isBadRequest());
    }

    @Test
    @SuppressWarnings("unchecked")
    void userDetailShouldReturnFlatUserStatsAndRecentActivities() throws Exception {
        SysUser u = new SysUser();
        u.setId(55L);
        u.setUsername("detailUser");
        u.setEmail("d@example.com");
        u.setRole("user");
        u.setTenantRole("MEMBER");
        u.setTenantId(10L);
        u.setDisabled(false);
        u.setCreatedAt(LocalDateTime.of(2026, 12, 20, 10, 0));
        when(userMapper.selectById(55L)).thenReturn(u);
        when(jdbcTemplate.queryForObject(contains("FROM api_key WHERE user_id"), eq(Long.class), any(Object[].class)))
                .thenReturn(3L);
        when(jdbcTemplate.query(contains("FROM audit_log"), any(org.springframework.jdbc.core.RowMapper.class), eq(55L)))
                .thenReturn(List.of(Map.of("action", "LOGIN_SUCCESS", "detail", "登录成功")));

        var resp = controller.userDetail(55L);
        Map<String, Object> data = resp.getData();
        assertEquals("detailUser", data.get("username"));
        assertEquals("detailUser", ((Map<String, Object>) data.get("user")).get("username"));
        Map<String, Object> stats = (Map<String, Object>) data.get("stats");
        assertEquals(3L, stats.get("apiKeyCount"));
        assertTrue(data.containsKey("conversationCount") == false && stats.containsKey("conversationCount"));
        assertTrue(data.get("recentActivities") instanceof List);

        mvc.perform(get("/api/admin/users/999"))
                .andExpect(status().isNotFound());
    }
}
