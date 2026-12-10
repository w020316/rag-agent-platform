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
 * VIEWER 可查看知识库、会话、工具与检索调试结果，但禁止创建/修改/删除业务数据。
 * 个人中心（改密码、登出）不受限制。
 */
@Component
public class TenantWriteGuardFilter extends OncePerRequestFilter {

    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final List<String> PROTECTED_PREFIXES = List.of(
            "/api/kb", "/api/chat", "/api/conversations", "/api/mcp",
            "/api/evaluations", "/api/tenant", "/api/keys"
    );

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal != null && principal.isViewer()
                && MUTATING_METHODS.contains(request.getMethod().toUpperCase())
                && isProtected(request.getRequestURI())) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"code\":403,\"message\":\"当前为只读成员，无权限执行此操作\"}");
            return;
        }
        filterChain.doFilter(request, response);
    }

    private boolean isProtected(String uri) {
        return PROTECTED_PREFIXES.stream().anyMatch(uri::startsWith);
    }
}
