package com.ragagent.security;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.auth.ApiKey;
import com.ragagent.auth.ApiKeyMapper;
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
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.HexFormat;

/**
 * 开放 API Key 认证过滤器（M-12）：
 * 第三方通过 X-API-Key 请求头调用开放接口，等效于对应租户用户的 JWT 身份。
 * 携带 Authorization 头的请求仍走 JWT 通道，两者互不干扰。
 */
@Component
@RequiredArgsConstructor
public class ApiKeyAuthFilter extends OncePerRequestFilter {

    public static final String API_KEY_HEADER = "X-API-Key";

    private final ApiKeyMapper apiKeyMapper;
    private final SysUserMapper userMapper;

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String apiKey = request.getHeader(API_KEY_HEADER);
        if (StringUtils.hasText(apiKey)) {
            // Authorization 头优先，保持 JWT 通道不受影响
            if (StringUtils.hasText(request.getHeader("Authorization"))) {
                filterChain.doFilter(request, response);
                return;
            }
            ApiKey key = apiKeyMapper.selectOne(new LambdaQueryWrapper<ApiKey>()
                    .eq(ApiKey::getKeyHash, sha256(apiKey.trim()))
                    .eq(ApiKey::getRevoked, false));
            if (key == null) {
                response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                response.setContentType("application/json;charset=UTF-8");
                response.getWriter().write("{\"code\":401,\"message\":\"无效或已吊销的 API Key\"}");
                return;
            }
            SysUser owner = userMapper.selectById(key.getUserId());
            if (owner == null || Boolean.TRUE.equals(owner.getDisabled())) {
                response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                response.setContentType("application/json;charset=UTF-8");
                response.getWriter().write("{\"code\":401,\"message\":\"密钥所属账号不可用\"}");
                return;
            }
            TenantContext.UserPrincipal principal = new TenantContext.UserPrincipal(
                    key.getUserId(), key.getTenantId(), "api-key:" + key.getKeyPrefix(),
                    owner.getRole() != null ? owner.getRole() : "user",
                    owner.getTenantRole() != null ? owner.getTenantRole() : "OWNER");
            TenantContext.set(principal);
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                    principal, null, Collections.emptyList()));
            try {
                ApiKey touch = new ApiKey();
                touch.setId(key.getId());
                touch.setLastUsedAt(LocalDateTime.now());
                apiKeyMapper.updateById(touch);
                filterChain.doFilter(request, response);
            } finally {
                TenantContext.clear();
                SecurityContextHolder.clearContext();
            }
            return;
        }
        filterChain.doFilter(request, response);
    }

    public static String sha256(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
