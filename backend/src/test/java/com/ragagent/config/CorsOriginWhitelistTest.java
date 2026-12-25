package com.ragagent.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;

import static org.junit.jupiter.api.Assertions.*;

class CorsOriginWhitelistTest {

    private CorsConfiguration buildCors(String rawOrigins) {
        SecurityConfig config = new SecurityConfig(null, null, null, null);
        ReflectionTestUtils.setField(config, "allowedOrigins", rawOrigins);
        CorsConfigurationSource source = config.corsConfigurationSource();
        return source.getCorsConfiguration(new MockHttpServletRequest("GET", "/api/auth/me"));
    }

    @Test
    void shouldAllowExactConfiguredOriginWithCredentials() {
        CorsConfiguration cors = buildCors("https://nexusrag-app.onrender.com, https://rag-agent-platform-ten.vercel.app");
        assertEquals("https://nexusrag-app.onrender.com", cors.checkOrigin("https://nexusrag-app.onrender.com"));
        assertEquals(Boolean.TRUE, cors.getAllowCredentials());
    }

    @Test
    void shouldIgnoreWildcardOriginsEvenIfEnvStillContainsEdgeoneWildcard() {
        // 模拟 Render Dashboard 存量 APP_CORS_ALLOWED_ORIGINS 仍残留 https://*.edgeone.app 的场景
        CorsConfiguration cors = buildCors("https://nexusrag-app.onrender.com,https://*.edgeone.app, *");
        assertEquals("https://nexusrag-app.onrender.com", cors.checkOrigin("https://nexusrag-app.onrender.com"));
        assertNull(cors.checkOrigin("https://security-audit-check.edgeone.app"), "任意 EdgeOne 子域不得获得跨域放行");
        assertNull(cors.checkOrigin("https://evil.example.com"), "任意未列域名不得获得跨域放行");
    }

    @Test
    void defaultOriginsShouldNotContainWildcard() throws Exception {
        // 直接从 @Value 注解默认值校验不含 *.edgeone.app 或任何通配符
        String valueExpr = SecurityConfig.class.getDeclaredField("allowedOrigins")
                .getAnnotation(org.springframework.beans.factory.annotation.Value.class).value();
        assertFalse(valueExpr.contains("edgeone.app"), "代码默认 CORS 白名单不得再含 edgeone.app 通配");
        assertFalse(valueExpr.contains("*"), "代码默认 CORS 白名单不得含通配符");
    }
}
