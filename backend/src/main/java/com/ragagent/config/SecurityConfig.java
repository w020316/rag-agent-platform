package com.ragagent.config;

import com.ragagent.security.ApiKeyAuthFilter;
import com.ragagent.security.JwtAuthFilter;
import com.ragagent.security.RateLimitFilter;
import com.ragagent.security.TenantWriteGuardFilter;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;

@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthFilter jwtAuthFilter;
    private final com.ragagent.security.ApiKeyAuthFilter apiKeyAuthFilter;
    private final com.ragagent.security.TenantWriteGuardFilter tenantWriteGuardFilter;
    private final RuntimeConfigService runtimeConfigService;

    @Value("${app.cors.allowed-origins:http://localhost:3000,http://127.0.0.1:3000,https://rag-agent-platform-ten.vercel.app,https://nexusrag-app.onrender.com,https://rag-agent-frontend-s1h4.onrender.com}")
    private String allowedOrigins;

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) -> {
                            writeJsonError(response, 401, "未登录或登录已过期，请重新登录");
                        })
                        .accessDeniedHandler((request, response, accessDeniedException) -> {
                            writeJsonError(response, 403, "无权限执行该操作");
                        })
                )
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/health", "/api/health/live", "/actuator/health", "/actuator/health/**", "/api/share/**").permitAll()
                        // 开放 API 文档（OpenAPI JSON 与 Swagger UI）匿名只读可访问，不含密钥或内部配置
                        .requestMatchers("/v3/api-docs", "/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.POST,
                                "/api/auth/login", "/api/auth/register", "/api/auth/forgot",
                                "/api/auth/reset-password", "/api/auth/logout").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/auth/reset-password/validate").permitAll()
                        .requestMatchers("/api/auth/**").authenticated()
                        // 初始 REQUEST 派发已完成认证与角色/白名单鉴权；STATELESS 下 SseEmitter 完成后的 ASYNC/ERROR 重派发
                        // 不再带 SecurityContext（自定义 Filter 默认跳过非 REQUEST 派发），若仍要求认证会导致 SSE 收尾 403 强断 TCP
                        .dispatcherTypeMatchers(jakarta.servlet.DispatcherType.ASYNC, jakarta.servlet.DispatcherType.ERROR).permitAll()
                        .requestMatchers("/error").permitAll()
                        .anyRequest().authenticated()
                )
                // 锚点必须先已注册（内置 Filter 默认已注册，自定义 Filter 先 add 后注册 order），
                // 期望顺序：ApiKeyAuthFilter -> JwtAuthFilter -> TenantWriteGuardFilter -> RateLimitFilter，均在授权之前
                .addFilterBefore(apiKeyAuthFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterAfter(jwtAuthFilter, ApiKeyAuthFilter.class)
                .addFilterAfter(tenantWriteGuardFilter, JwtAuthFilter.class)
                .addFilterAfter(new RateLimitFilter(runtimeConfigService), TenantWriteGuardFilter.class);
        return http.build();
    }

    // 自定义 Filter 同时声明为 @Component，必须关闭 Spring Boot 默认的 Servlet 容器级注册，
    // 避免在 Spring Security 链之外再执行一遍（OncePerRequestFilter 会让链内实例被跳过，导致 SecurityContextHolderFilter 覆盖认证）
    @Bean
    public FilterRegistrationBean<ApiKeyAuthFilter> apiKeyAuthFilterRegistration(ApiKeyAuthFilter filter) {
        FilterRegistrationBean<ApiKeyAuthFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }

    @Bean
    public FilterRegistrationBean<JwtAuthFilter> jwtAuthFilterRegistration(JwtAuthFilter filter) {
        FilterRegistrationBean<JwtAuthFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }

    @Bean
    public FilterRegistrationBean<TenantWriteGuardFilter> tenantWriteGuardFilterRegistration(TenantWriteGuardFilter filter) {
        FilterRegistrationBean<TenantWriteGuardFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }

    private static void writeJsonError(jakarta.servlet.http.HttpServletResponse response,
                                       int status, String message) throws java.io.IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":" + status + ",\"message\":\"" + message + "\"}");
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        // allowCredentials=true 下禁用任何带 * 的通配 Origin：防止任意子域借 Cookie 跨站读取响应。
        // 对线上环境变量残留的通配项采取「忽略并打 WARN」而非启动失败，避免阻塞滚动发布。
        List<String> exactOrigins = java.util.Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .filter(s -> {
                    if (s.contains("*")) {
                        org.slf4j.LoggerFactory.getLogger(SecurityConfig.class)
                                .warn("已忽略带通配符的 CORS Origin（allowCredentials=true 下禁用通配）：{}", s);
                        return false;
                    }
                    return true;
                })
                .toList();
        config.setAllowedOrigins(exactOrigins);
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setExposedHeaders(List.of("X-Request-Id", "X-RateLimit-Limit", "X-RateLimit-Remaining",
                "X-RateLimit-Reset", "Retry-After", "Content-Disposition"));
        config.setAllowCredentials(true);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public io.swagger.v3.oas.models.OpenAPI nexusRagOpenAPI() {
        return new io.swagger.v3.oas.models.OpenAPI()
                .info(new io.swagger.v3.oas.models.info.Info()
                        .title("NexusRAG API")
                        .version("2.9.1")
                        .description("NexusRAG 接口文档。开放接口支持 X-API-Key 鉴权，权限范围："
                                + "kb:read（知识库/文档只读）、kb:search（检索调试）、chat:stream（流式问答）。"
                                + "超过 monthlyQuota 月度配额返回 429。"))
                .components(new io.swagger.v3.oas.models.Components()
                        .addSecuritySchemes("ApiKeyAuth", new io.swagger.v3.oas.models.security.SecurityScheme()
                                .type(io.swagger.v3.oas.models.security.SecurityScheme.Type.APIKEY)
                                .in(io.swagger.v3.oas.models.security.SecurityScheme.In.HEADER)
                                .name("X-API-Key")
                                .description("开放 API Key（nxr_ 前缀）。scopes: kb:read, kb:search, chat:stream"))
                        .addSecuritySchemes("BearerAuth", new io.swagger.v3.oas.models.security.SecurityScheme()
                                .type(io.swagger.v3.oas.models.security.SecurityScheme.Type.HTTP)
                                .scheme("bearer")
                                .bearerFormat("JWT")));
    }
}
