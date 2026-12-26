package com.ragagent.config;

import com.ragagent.auth.SysUserMapper;
import com.ragagent.security.JwtAuthFilter;
import com.ragagent.security.JwtTokenProvider;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

/**
 * Swagger / OpenAPI 匿名只读放行回归：无效/过期 JWT 不应拦截公开文档资源。
 */
class SwaggerSecurityPermitTest {

    @Test
    void invalidBearerTokenShouldNotBlockSwaggerOrOpenApiDocs() throws Exception {
        JwtAuthFilter jwtFilter = new JwtAuthFilter(
                mock(JwtTokenProvider.class), mock(SysUserMapper.class), mock(JdbcTemplate.class));
        for (String path : new String[]{"/v3/api-docs", "/v3/api-docs/swagger-config", "/swagger-ui/index.html", "/swagger-ui.html"}) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", path);
            req.setRequestURI(path);
            req.addHeader("Authorization", "Bearer invalid.or.expired.jwt");
            MockHttpServletResponse res = new MockHttpServletResponse();
            boolean[] chainCalled = {false};
            jwtFilter.doFilter(req, res, (q, s) -> chainCalled[0] = true);
            assertTrue(chainCalled[0], path + " 不应被过期凭证拦截");
            assertEquals(200, res.getStatus());
        }

        // 受保护接口携带无效 JWT 仍必须 401
        MockHttpServletRequest protectedReq = new MockHttpServletRequest("GET", "/api/admin/config");
        protectedReq.addHeader("Authorization", "Bearer invalid.or.expired.jwt");
        MockHttpServletResponse protectedRes = new MockHttpServletResponse();
        jwtFilter.doFilter(protectedReq, protectedRes, (q, s) -> fail("无效凭证访问受保护接口不应放行"));
        assertEquals(401, protectedRes.getStatus());
    }
}
