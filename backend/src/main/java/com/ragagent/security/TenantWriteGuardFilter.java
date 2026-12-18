package com.ragagent.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Set;

/**
 * 只读成员（VIEWER）写保护：
 * - 允许：问答（POST /api/chat/stream）、检索调试（POST /api/kb/{id}/search-debug）、
 *   只读查看（全部 GET：知识库、文档、会话、分享、工具、评估等）；
 *   为支持问答链路，另允许创建会话（POST /api/conversations）与在会话内切换知识库（PATCH /api/conversations/{id}/kb）。
 * - 禁止：成员管理、知识库增删改、文档上传/删除/重建索引、分享设置修改、
 *   会话删除/重命名/置顶/分享、评估与 API Key 写入等，并返回明确 403 文案。
 * 个人中心（改密码、登出）不受限制。
 */
@Component
public class TenantWriteGuardFilter extends OncePerRequestFilter {

    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final List<String> PROTECTED_PREFIXES = List.of(
            "/api/kb", "/api/chat", "/api/conversations", "/api/mcp",
            "/api/evaluations", "/api/tenant", "/api/keys"
    );
    private static final String VIEWER_DENIED_MESSAGE =
            "当前为只读成员（VIEWER），无权限执行该操作：可进行问答、检索与查看，"
                    + "不能修改知识库、成员或分享设置；如需写入权限请联系团队所有者或管理员";

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal != null && principal.isViewer()
                && MUTATING_METHODS.contains(request.getMethod().toUpperCase())
                && isProtected(request.getRequestURI())
                && !isViewerAllowed(request)) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"code\":403,\"message\":\"" + VIEWER_DENIED_MESSAGE + "\"}");
            return;
        }
        filterChain.doFilter(request, response);
    }

    private boolean isProtected(String uri) {
        return PROTECTED_PREFIXES.stream().anyMatch(uri::startsWith);
    }

    /** 只读成员在写方法下仍可执行的只读/问答类端点 */
    private boolean isViewerAllowed(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String method = request.getMethod().toUpperCase();
        if ("POST".equals(method) && uri.startsWith("/api/chat/")) {
            // 问答（SSE 流式）本身不修改知识库/成员/分享配置
            return true;
        }
        if ("POST".equals(method) && "/api/conversations".equals(uri)) {
            // 新建会话是发起问答的载体
            return true;
        }
        if ("PATCH".equals(method) && uri.matches("^/api/conversations/\\d+/kb$")) {
            // 会话内切换知识库，用于按不同知识库提问
            return true;
        }
        return "POST".equals(method) && uri.matches("^/api/kb/\\d+/search-debug$");
    }
}
