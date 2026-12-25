package com.ragagent.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.io.IOException;

import static org.junit.jupiter.api.Assertions.*;

/**
 * v2.8.0 / P2-10 回归：只读成员（VIEWER）应可正常问答、检索与查看，
 * 其余写操作仍必须被 403 拦截并返回明确中文文案。
 */
class TenantWriteGuardFilterTest {

    private final TenantWriteGuardFilter filter = new TenantWriteGuardFilter();

    @BeforeEach
    void setUp() {
        TenantContext.set(new TenantContext.UserPrincipal(2L, 1L, "viewer", "user", "VIEWER"));
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private int invoke(String method, String uri) throws ServletException, IOException {
        MockHttpServletRequest request = new MockHttpServletRequest(method, uri);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = (req, res) -> {
            // 放行标记
            ((MockHttpServletResponse) res).setStatus(200);
        };
        filter.doFilter(request, response, chain);
        return response.getStatus();
    }

    @Test
    void viewer_shouldBeAllowedToChatCreateConversationSwitchKbAndSearchDebug() throws Exception {
        assertEquals(200, invoke("POST", "/api/chat/stream"));
        assertEquals(200, invoke("POST", "/api/conversations"));
        assertEquals(200, invoke("PATCH", "/api/conversations/12/kb"));
        assertEquals(200, invoke("POST", "/api/kb/5/search-debug"));
    }

    @Test
    void viewer_shouldStillReadEverythingViaGet() throws Exception {
        assertEquals(200, invoke("GET", "/api/kb"));
        assertEquals(200, invoke("GET", "/api/kb/5/documents"));
        assertEquals(200, invoke("GET", "/api/conversations"));
        assertEquals(200, invoke("GET", "/api/ai/providers"));
    }

    @Test
    void viewer_shouldBeBlockedFromWritesWithReadableMessage() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/kb/5/documents");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> fail("VIEWER 写操作不应进入后续过滤链"));

        assertEquals(403, response.getStatus());
        String body = response.getContentAsString();
        assertTrue(body.contains("403"));
        assertTrue(body.contains("VIEWER"), body);
        assertTrue(body.contains("只读成员"), body);

        assertEquals(403, invoke("DELETE", "/api/kb/5"));
        assertEquals(403, invoke("POST", "/api/kb/5/documents/batch-delete"));
        assertEquals(403, invoke("POST", "/api/conversations/12/share"));
        assertEquals(403, invoke("DELETE", "/api/conversations/12/share"));
        assertEquals(403, invoke("DELETE", "/api/conversations/governance/12"));
        assertEquals(403, invoke("DELETE", "/api/keys/1"));
        assertEquals(403, invoke("POST", "/api/evaluations"));
    }

    @Test
    void viewer_shouldManageOwnConversationsAndFeedbackPerLatestPolicy() throws Exception {
        assertEquals(200, invoke("POST", "/api/chat/cancel"));
        assertEquals(200, invoke("PATCH", "/api/conversations/12"));
        assertEquals(200, invoke("DELETE", "/api/conversations/12"));
        assertEquals(200, invoke("DELETE", "/api/conversations"));
        assertEquals(200, invoke("PATCH", "/api/conversations/12/pin"));
        assertEquals(200, invoke("PATCH", "/api/conversations/12/tag"));
        assertEquals(200, invoke("POST", "/api/conversations/12/messages/34/feedback"));
        assertEquals(200, invoke("POST", "/api/conversations/folders"));
        assertEquals(200, invoke("PATCH", "/api/conversations/folders/3"));
        assertEquals(200, invoke("DELETE", "/api/conversations/folders/3"));
        assertEquals(200, invoke("POST", "/api/kbs/5/search-debug"));

        // 错误方法或未映射的会话子路径不放行
        assertEquals(403, invoke("PUT", "/api/conversations/12"));
        assertEquals(403, invoke("PUT", "/api/conversations"));
        assertEquals(403, invoke("POST", "/api/conversations/12"));
    }

    @Test
    void viewer_encodedOrMalformedPathsMustNotBypassGuard() throws Exception {
        // %6b = k，解码后命中受保护知识库路径，必须 403
        assertEquals(403, invoke("DELETE", "/api/%6bb/5"));
        assertEquals(403, invoke("POST", "/api/kb/5/documents/%2e%2e/batch"));
        // %73 = s，share 被编码也不能放行
        assertEquals(403, invoke("POST", "/api/conversations/12/%73hare"));
        // 分号矩阵参数、反斜杠、编码斜杠直接 400
        assertEquals(400, invoke("PATCH", "/api/conversations/12;foo=1"));
        assertEquals(400, invoke("DELETE", "/api/conversations/12%2f..%2f13"));
    }

    @Test
    void nonViewer_shouldNotBeAffected() throws Exception {
        TenantContext.set(new TenantContext.UserPrincipal(3L, 1L, "member", "user", "MEMBER"));
        assertEquals(200, invoke("POST", "/api/kb/5/documents/batch-delete"));
        assertEquals(200, invoke("DELETE", "/api/kb/5"));
    }
}
