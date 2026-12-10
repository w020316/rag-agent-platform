package com.ragagent.security;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;

@Component
@RequiredArgsConstructor
public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtTokenProvider jwtTokenProvider;
    private final SysUserMapper userMapper;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        try {
            String token = resolveToken(request);
            if (StringUtils.hasText(token)) {
                TenantContext.UserPrincipal principal;
                String jti = null;
                try {
                    JwtTokenProvider.ParsedToken parsed = jwtTokenProvider.parseTokenWithJti(token);
                    principal = parsed.principal();
                    jti = parsed.jti();
                } catch (Exception e) {
                    // 公开路径（分享页等）不应因本地过期 Cookie 被拦截
                    if (isPublicPath(request.getRequestURI())) {
                        filterChain.doFilter(request, response);
                        return;
                    }
                    unauthorized(response, "登录已过期或凭证无效");
                    return;
                }
                // 会话吊销校验（登录设备管理）：被吊销的 jti 立即失效
                if (StringUtils.hasText(jti) && sessionRevoked(jti)) {
                    if (isPublicPath(request.getRequestURI())) {
                        filterChain.doFilter(request, response);
                        return;
                    }
                    unauthorized(response, "该登录会话已在其他设备注销，请重新登录");
                    return;
                }
                // 每次请求回读账号状态：禁用立即生效，角色/租户变更无需等待 Token 过期
                SysUser current = userMapper.selectById(principal.getUserId());
                if (current == null) {
                    if (isPublicPath(request.getRequestURI())) {
                        filterChain.doFilter(request, response);
                        return;
                    }
                    unauthorized(response, "账号不存在或已被删除");
                    return;
                }
                if (Boolean.TRUE.equals(current.getDisabled())) {
                    if (isPublicPath(request.getRequestURI())) {
                        filterChain.doFilter(request, response);
                        return;
                    }
                    unauthorized(response, "账号已被禁用，请联系管理员");
                    return;
                }
                principal = new TenantContext.UserPrincipal(
                        current.getId(),
                        current.getTenantId(),
                        current.getUsername(),
                        current.getRole() != null ? current.getRole() : "user",
                        current.getTenantRole() != null ? current.getTenantRole() : "OWNER");
                TenantContext.set(principal);
                UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                        principal, null, Collections.emptyList());
                SecurityContextHolder.getContext().setAuthentication(auth);
            }
            filterChain.doFilter(request, response);
        } finally {
            TenantContext.clear();
        }
    }

    private boolean sessionRevoked(String jti) {
        try {
            Boolean revoked = jdbcTemplate.queryForObject(
                    "SELECT revoked FROM sys_session WHERE jti = ?", Boolean.class, jti);
            return Boolean.TRUE.equals(revoked);
        } catch (org.springframework.dao.EmptyResultDataAccessException e) {
            // 旧 Token 或会话记录缺失：不阻断，按有效期自然过期
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    /** 公开路径：不因无效/过期凭证中断请求，交由 SecurityConfig 的 permitAll 处理 */
    private boolean isPublicPath(String uri) {
        return uri.startsWith("/api/share")
                || uri.startsWith("/api/health")
                || uri.startsWith("/actuator/health")
                || uri.startsWith("/api/auth/");
    }

    private void unauthorized(HttpServletResponse response, String message) throws IOException {
        SecurityContextHolder.clearContext();
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":401,\"message\":\"" + message + "\"}");
    }

    /** C-14：优先 Authorization 头，其次 httpOnly Cookie（nexusrag_token） */
    private String resolveToken(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (StringUtils.hasText(header) && header.startsWith("Bearer ")) {
            return header.substring(7);
        }
        jakarta.servlet.http.Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (jakarta.servlet.http.Cookie cookie : cookies) {
                if ("nexusrag_token".equals(cookie.getName()) && StringUtils.hasText(cookie.getValue())) {
                    return cookie.getValue();
                }
            }
        }
        return null;
    }
}
