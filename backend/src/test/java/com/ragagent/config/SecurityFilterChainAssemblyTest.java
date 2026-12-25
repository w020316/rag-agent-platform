package com.ragagent.config;

import com.ragagent.security.ApiKeyAuthFilter;
import com.ragagent.security.JwtAuthFilter;
import com.ragagent.security.RateLimitFilter;
import com.ragagent.security.TenantWriteGuardFilter;
import jakarta.servlet.Filter;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.security.servlet.SecurityAutoConfiguration;
import org.springframework.boot.autoconfigure.security.servlet.SecurityFilterAutoConfiguration;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.access.intercept.AuthorizationFilter;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class SecurityFilterChainAssemblyTest {

    @Configuration
    @Import(SecurityConfig.class)
    static class FilterBeans {
        @Bean
        public JwtAuthFilter jwtAuthFilter() {
            return mock(JwtAuthFilter.class);
        }

        @Bean
        public ApiKeyAuthFilter apiKeyAuthFilter() {
            return mock(ApiKeyAuthFilter.class);
        }

        @Bean
        public TenantWriteGuardFilter tenantWriteGuardFilter() {
            return mock(TenantWriteGuardFilter.class);
        }

        @Bean
        public RuntimeConfigService runtimeConfigService() {
            return mock(RuntimeConfigService.class);
        }
    }

    @Test
    void securityFilterChainShouldAssembleInRequiredOrderWithoutContainerDuplicateFilters() {
        new WebApplicationContextRunner()
                .withConfiguration(org.springframework.boot.autoconfigure.AutoConfigurations.of(
                        SecurityAutoConfiguration.class, SecurityFilterAutoConfiguration.class,
                        org.springframework.boot.autoconfigure.web.servlet.WebMvcAutoConfiguration.class))
                .withUserConfiguration(FilterBeans.class)
                .run(context -> {
                    assertNull(context.getStartupFailure(), "Spring Security 过滤链必须能真实装配成功");

                    FilterRegistrationBean<?> apiKeyReg = context.getBean("apiKeyAuthFilterRegistration", FilterRegistrationBean.class);
                    FilterRegistrationBean<?> jwtReg = context.getBean("jwtAuthFilterRegistration", FilterRegistrationBean.class);
                    FilterRegistrationBean<?> guardReg = context.getBean("tenantWriteGuardFilterRegistration", FilterRegistrationBean.class);
                    assertFalse(apiKeyReg.isEnabled(), "ApiKeyAuthFilter 不得再由 Servlet 容器自动注册执行");
                    assertFalse(jwtReg.isEnabled(), "JwtAuthFilter 不得再由 Servlet 容器自动注册执行");
                    assertFalse(guardReg.isEnabled(), "TenantWriteGuardFilter 不得再由 Servlet 容器自动注册执行");

                    SecurityFilterChain chain = context.getBean("securityFilterChain", SecurityFilterChain.class);
                    List<Filter> filters = chain.getFilters();

                    int apiKeyIdx = indexOfInstance(filters, ApiKeyAuthFilter.class);
                    int jwtIdx = indexOfInstance(filters, JwtAuthFilter.class);
                    int guardIdx = indexOfInstance(filters, TenantWriteGuardFilter.class);
                    int rateIdx = indexOfInstance(filters, RateLimitFilter.class);
                    int usernamePwdIdx = indexOfInstance(filters, UsernamePasswordAuthenticationFilter.class);
                    int authzIdx = indexOfInstance(filters, AuthorizationFilter.class);

                    assertTrue(apiKeyIdx >= 0 && jwtIdx > apiKeyIdx, "JwtAuthFilter 应在 ApiKeyAuthFilter 之后");
                    assertTrue(usernamePwdIdx < 0 || apiKeyIdx < usernamePwdIdx, "ApiKeyAuthFilter 应在 UsernamePasswordAuthenticationFilter 之前");
                    assertTrue(guardIdx > jwtIdx, "TenantWriteGuardFilter 应在 JwtAuthFilter 之后");
                    assertTrue(rateIdx > guardIdx, "RateLimitFilter 应在 TenantWriteGuardFilter 之后");
                    assertTrue(authzIdx > rateIdx, "自定义认证/守卫/限流过滤器必须都在授权 AuthorizationFilter 之前");
                });
    }

    private static int indexOfInstance(List<Filter> filters, Class<?> type) {
        for (int i = 0; i < filters.size(); i++) {
            if (type.isInstance(filters.get(i))) return i;
        }
        return -1;
    }
}
