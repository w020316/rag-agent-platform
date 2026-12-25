package com.ragagent.config;

import com.ragagent.auth.ApiKeyMapper;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.security.ApiKeyAuthFilter;
import com.ragagent.security.JwtAuthFilter;
import com.ragagent.security.JwtTokenProvider;
import com.ragagent.security.TenantWriteGuardFilter;
import jakarta.servlet.DispatcherType;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.security.servlet.SecurityAutoConfiguration;
import org.springframework.boot.autoconfigure.security.servlet.SecurityFilterAutoConfiguration;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;

import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ChatStreamSecurityDispatchTest {

    @Configuration
    @Import(SecurityConfig.class)
    static class TestConfig {
        @Bean
        public JwtAuthFilter jwtAuthFilter() {
            return new JwtAuthFilter(mock(JwtTokenProvider.class), mock(SysUserMapper.class), mock(JdbcTemplate.class));
        }

        @Bean
        public ApiKeyAuthFilter apiKeyAuthFilter() {
            return new ApiKeyAuthFilter(mock(ApiKeyMapper.class), mock(SysUserMapper.class));
        }

        @Bean
        public TenantWriteGuardFilter tenantWriteGuardFilter() {
            return new TenantWriteGuardFilter();
        }

        @Bean
        public RuntimeConfigService runtimeConfigService() {
            RuntimeConfigService config = mock(RuntimeConfigService.class);
            org.mockito.Mockito.when(config.getRateLimitPerMinute()).thenReturn(30);
            return config;
        }
    }

    @RestController
    static class DummyChatController {
        @PostMapping("/api/chat/stream")
        public String stream() {
            return "ok";
        }

        @org.springframework.web.bind.annotation.GetMapping("/error")
        public String errorPage() {
            return "err";
        }
    }

    private MockMvc mockMvc(WebApplicationContext wac) {
        jakarta.servlet.Filter securityChain = wac.getBean("springSecurityFilterChain", jakarta.servlet.Filter.class);
        return MockMvcBuilders.webAppContextSetup(wac)
                .addFilters(securityChain)
                .build();
    }

    private static org.springframework.test.web.servlet.request.RequestPostProcessor dispatcherType(DispatcherType type) {
        return req -> {
            req.setDispatcherType(type);
            return req;
        };
    }

    @Test
    void asyncAndErrorDispatchShouldNotBeDeniedButUnauthenticatedRequestStill401() {
        new WebApplicationContextRunner()
                .withConfiguration(org.springframework.boot.autoconfigure.AutoConfigurations.of(
                        SecurityAutoConfiguration.class, SecurityFilterAutoConfiguration.class,
                        org.springframework.boot.autoconfigure.web.servlet.WebMvcAutoConfiguration.class))
                .withUserConfiguration(TestConfig.class, DummyChatController.class)
                .run(context -> {
                    org.junit.jupiter.api.Assertions.assertNull(context.getStartupFailure());
                    WebApplicationContext wac = context;
                    MockMvc mvc = mockMvc(wac);

                    // 1. 未认证初始 REQUEST 必须仍被拦截（401，不能被放开）
                    mvc.perform(post("/api/chat/stream")
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"question\":\"hello\"}"))
                            .andExpect(status().isUnauthorized());

                    // 2. ASYNC 派发（SseEmitter complete 后重派发）匿名也可完成响应，不被 401/403 拒绝
                    mvc.perform(post("/api/chat/stream")
                                    .with(dispatcherType(DispatcherType.ASYNC))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"question\":\"hello\"}"))
                            .andExpect(status().isOk());

                    // 3. ERROR 派发与 /error 路径 permitAll，不再刷 AuthorizationDeniedException
                    mvc.perform(get("/error").with(dispatcherType(DispatcherType.ERROR)))
                            .andExpect(status().isOk());
                    mvc.perform(post("/api/chat/stream")
                                    .with(dispatcherType(DispatcherType.ERROR))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{}"))
                            .andExpect(status().isOk());
                });
    }
}
