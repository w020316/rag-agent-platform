package com.ragagent.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.UriUtils;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 只读成员（VIEWER）写保护（v2.9.0 安全复审加固）：
 * - 统一使用 URL 解码 + 规范化后的路径判定，防止 %6b / %73 等编码绕过与分号矩阵参数混淆；
 * - 放行：问答与取消（POST /api/chat/stream、/api/chat/cancel）、检索调试（search-debug）、
 *   本人会话治理（会话与文件夹的增删改、消息反馈），但显式排除治理端点 /governance/** 与分享配置 /share；
 * - 其余受保护共享资源写操作一律拒绝，并返回与资源类型匹配的准确中文原因。
 */
@Component
public class TenantWriteGuardFilter extends OncePerRequestFilter {

    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final List<String> PROTECTED_PREFIXES = List.of(
            "/api/kb", "/api/kbs", "/api/chat", "/api/conversations", "/api/mcp",
            "/api/evaluations", "/api/tenant", "/api/keys"
    );

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String path = normalizePath(request);
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal != null && principal.isViewer()
                && MUTATING_METHODS.contains(request.getMethod().toUpperCase(Locale.ROOT))) {
            // 含反斜杠、分号参数或编码/二次编码斜杠的变形路径不做放行推断
            String rawLower = request.getRequestURI() != null ? request.getRequestURI().toLowerCase(Locale.ROOT) : "";
            if (path == null || path.contains("\\") || path.contains(";")
                    || path.toLowerCase(Locale.ROOT).contains("%2f")
                    || rawLower.contains("%2f") || rawLower.contains("%5c")) {
                writeDenied(response, 400, "请求路径不合法");
                return;
            }
            if (isProtected(path) && !isViewerAllowed(request.getMethod(), path)) {
                writeDenied(response, HttpServletResponse.SC_FORBIDDEN, deniedMessage(path));
                return;
            }
        }
        filterChain.doFilter(request, response);
    }

    private void writeDenied(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":" + status + ",\"message\":\"" + message + "\"}");
    }

    /** 解码百分号编码（不将 + 转为空格），合并连续斜杠并去除尾部斜杠（根路径除外） */
    static String normalizePath(HttpServletRequest request) {
        String raw = request.getRequestURI();
        if (raw == null) return "";
        String path = UriUtils.decode(raw, StandardCharsets.UTF_8);
        while (path.contains("//")) {
            path = path.replace("//", "/");
        }
        if (path.length() > 1 && path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }
        return path;
    }

    private boolean isProtected(String uri) {
        return PROTECTED_PREFIXES.stream().anyMatch(uri::startsWith);
    }

    /** 只读成员在写方法下仍可执行的本人资源与问答类端点（精确匹配，拒绝治理与分享路径） */
    private boolean isViewerAllowed(String method, String uri) {
        String m = method.toUpperCase(Locale.ROOT);
        if ("POST".equals(m) && ("/api/chat/stream".equals(uri) || "/api/chat/cancel".equals(uri))) {
            return true;
        }
        if (uri.matches("^/api/(kb|kbs)/\\d+/search-debug$") && "POST".equals(m)) {
            return true;
        }
        if (uri.startsWith("/api/conversations/governance") || uri.contains("/share")) {
            return false;
        }
        if (uri.startsWith("/api/conversations")) {
            // 严格按真实控制器映射的「方法 + 路径」放行本人会话/文件夹操作
            if ("POST".equals(m)) {
                return uri.matches("^/api/conversations$")
                        || uri.matches("^/api/conversations/\\d+/messages/\\d+/feedback$")
                        || uri.matches("^/api/conversations/folders$");
            }
            if ("DELETE".equals(m)) {
                return uri.matches("^/api/conversations$")
                        || uri.matches("^/api/conversations/\\d+$")
                        || uri.matches("^/api/conversations/folders/\\d+$");
            }
            if ("PATCH".equals(m)) {
                return uri.matches("^/api/conversations/\\d+$")
                        || uri.matches("^/api/conversations/\\d+/(pin|kb|folder|tag)$")
                        || uri.matches("^/api/conversations/folders/\\d+$");
            }
        }
        return false;
    }

    static String deniedMessage(String uri) {
        if (uri != null && uri.contains("/share")) {
            return "只读成员（VIEWER）不能开启或修改分享链接";
        }
        if (uri != null && uri.startsWith("/api/tenant")) {
            return "只读成员（VIEWER）不能管理团队成员或邀请";
        }
        if (uri != null && uri.startsWith("/api/mcp")) {
            return "只读成员（VIEWER）不能修改或测试共享 MCP 工具配置";
        }
        if (uri != null && uri.startsWith("/api/evaluations")) {
            return "只读成员（VIEWER）不能修改团队共享评估数据";
        }
        if (uri != null && uri.startsWith("/api/keys")) {
            return "只读成员（VIEWER）不能创建、吊销或删除 API Key";
        }
        if (uri != null && (uri.startsWith("/api/kb") || uri.startsWith("/api/kbs"))) {
            return "只读成员（VIEWER）不能修改知识库、文档或分块配置；可正常提问、检索与管理本人会话";
        }
        return "只读成员（VIEWER）不能修改团队共享资源；可正常提问、检索与管理本人会话";
    }
}
