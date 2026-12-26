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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 开放 API Key 认证过滤器（M-12 / P0-01）：
 * 1) X-API-Key 非空且未携带 Authorization 时启用（JWT 凭证优先）；
 * 2) 除密钥有效性、过期时间与属主状态外，严格按路由+Scope 白名单放行，哪怕目标路径是 permitAll。
 */
@Component
@RequiredArgsConstructor
public class ApiKeyAuthFilter extends OncePerRequestFilter {

    public static final String API_KEY_HEADER = "X-API-Key";
    public static final String SCOPE_KB_READ = "kb:read";
    public static final String SCOPE_KB_SEARCH = "kb:search";
    public static final String SCOPE_CHAT_STREAM = "chat:stream";
    public static final String DEFAULT_SCOPES = "kb:read,kb:search,chat:stream";
    public static final String ATTR_AUTH_TYPE = "nexusrag.auth.type";
    public static final String ATTR_API_KEY_SCOPES = "nexusrag.apiKey.scopes";
    public static final String ATTR_API_KEY_ID = "nexusrag.apiKey.id";
    private static final Set<String> VALID_SCOPES = Set.of(SCOPE_KB_READ, SCOPE_KB_SEARCH, SCOPE_CHAT_STREAM);

    private final ApiKeyMapper apiKeyMapper;
    private final SysUserMapper userMapper;

    public static boolean isApiKeyAuth(HttpServletRequest request) {
        return request != null && ("api_key".equals(request.getAttribute(ATTR_AUTH_TYPE))
                || Boolean.TRUE.equals(request.getAttribute("nexusrag.apiKey.authenticated")));
    }

    /** 解析 scopes 字符串为合法集合；null/空白按默认三项 */
    public static Set<String> parseScopes(String rawScopes) {
        String raw = StringUtils.hasText(rawScopes) ? rawScopes : DEFAULT_SCOPES;
        LinkedHashSet<String> result = new LinkedHashSet<>();
        for (String part : raw.split(",")) {
            String s = part.trim();
            if (VALID_SCOPES.contains(s)) {
                result.add(s);
            }
        }
        return Collections.unmodifiableSet(result);
    }

    /** 校验用户传入的 scopes 输入（支持 Collection 或逗号分隔 String）；非法时抛 IllegalArgumentException */
    public static Set<String> validateAndNormalizeScopes(Object input) {
        if (input == null) {
            return parseScopes(DEFAULT_SCOPES);
        }
        if (input instanceof Collection<?> c && c.isEmpty()) {
            throw new IllegalArgumentException("API Key 至少需包含一个权限范围（kb:read / kb:search / chat:stream）");
        }
        List<String> tokens = new ArrayList<>();
        if (input instanceof Collection<?> c) {
            for (Object o : c) {
                if (o != null) tokens.addAll(Arrays.asList(String.valueOf(o).split(",")));
            }
        } else {
            tokens.addAll(Arrays.asList(String.valueOf(input).split(",")));
        }
        LinkedHashSet<String> result = new LinkedHashSet<>();
        for (String token : tokens) {
            String t = token.trim();
            if (!VALID_SCOPES.contains(t)) {
                throw new IllegalArgumentException("非法的 API Key scope: " + t);
            }
            result.add(t);
        }
        if (result.isEmpty()) {
            throw new IllegalArgumentException("API Key 至少需包含一个有效权限范围");
        }
        return Collections.unmodifiableSet(result);
    }

    public static String joinScopes(Set<String> scopes) {
        if (scopes == null || scopes.isEmpty()) return DEFAULT_SCOPES;
        return String.join(",", scopes);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String apiKey = request.getHeader(API_KEY_HEADER);
        // CORS 预检与 Authorization 头优先，保持 JWT 通道不受影响
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())
                || !StringUtils.hasText(apiKey) || StringUtils.hasText(request.getHeader("Authorization"))) {
            filterChain.doFilter(request, response);
            return;
        }
        try {
            ApiKey key = apiKeyMapper.selectOne(new LambdaQueryWrapper<ApiKey>()
                    .eq(ApiKey::getKeyHash, sha256(apiKey.trim()))
                    .eq(ApiKey::getRevoked, false));
            if (key == null) {
                writeError(response, 401, "无效或已吊销的 API Key");
                return;
            }
            // 到期时间统一以 UTC 比较（与创建/编辑时的 UTC 存储口径一致，避免非 UTC JVM 下提前过期）
            if (key.getExpiresAt() != null && !key.getExpiresAt().isAfter(LocalDateTime.now(java.time.ZoneOffset.UTC))) {
                writeError(response, 401, "API Key 已过期");
                return;
            }
            SysUser owner = userMapper.selectById(key.getUserId());
            if (owner == null || Boolean.TRUE.equals(owner.getDisabled())) {
                writeError(response, 401, "密钥所属账号不可用");
                return;
            }
            if (key.getTenantId() == null || owner.getTenantId() == null
                    || !key.getTenantId().equals(owner.getTenantId())) {
                writeError(response, 401, "密钥所属团队已变更，请重新生成密钥");
                return;
            }
            Set<String> scopes = parseScopes(key.getScopes());
            // 路由+Scope 白名单：认证通过但未命中白名单同样拒绝，且不更新 last_used_at
            if (!isAllowedRoute(request.getMethod(), request.getRequestURI(), scopes)) {
                writeError(response, 403, "API Key 权限范围不足或该接口不对开放密钥开放");
                return;
            }
            String currentMonth = java.time.YearMonth.now(java.time.ZoneOffset.UTC).toString();
            if (key.getMonthlyQuota() != null) {
                int usedThisMonth = currentMonth.equals(key.getQuotaMonth()) && key.getMonthlyUsed() != null
                        ? key.getMonthlyUsed() : 0;
                if (usedThisMonth >= key.getMonthlyQuota()) {
                    long retryAfterSec = java.time.Duration.between(java.time.Instant.now(),
                            java.time.LocalDate.now(java.time.ZoneOffset.UTC).withDayOfMonth(1).plusMonths(1)
                                    .atStartOfDay(java.time.ZoneOffset.UTC).toInstant()).getSeconds();
                    response.setHeader("Retry-After", String.valueOf(Math.max(1L, retryAfterSec)));
                    writeError(response, 429, "API Key 本月调用配额已达上限（每月 " + key.getMonthlyQuota()
                            + " 次），请下月再试或调整 monthlyQuota");
                    return;
                }
            }
            TenantContext.UserPrincipal principal = new TenantContext.UserPrincipal(
                    owner.getId(), owner.getTenantId(), owner.getUsername(),
                    owner.getRole() != null ? owner.getRole() : "user",
                    owner.getTenantRole() != null ? owner.getTenantRole() : "OWNER");
            TenantContext.set(principal);
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                    principal, null,
                    List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority("AUTH_API_KEY"))));
            request.setAttribute("nexusrag.apiKey.authenticated", Boolean.TRUE);
            request.setAttribute(ATTR_AUTH_TYPE, "api_key");
            request.setAttribute(ATTR_API_KEY_SCOPES, scopes);
            request.setAttribute(ATTR_API_KEY_ID, key.getId());
            try {
                // last_used_at 最多每 60 秒写一次，降低高频调用写放大
                java.time.LocalDateTime utcNow = LocalDateTime.now(java.time.ZoneOffset.UTC);
                if (key.getLastUsedAt() == null
                        || key.getLastUsedAt().isBefore(utcNow.minusSeconds(60))) {
                    try {
                        ApiKey touch = new ApiKey();
                        touch.setId(key.getId());
                        touch.setLastUsedAt(utcNow);
                        apiKeyMapper.updateById(touch);
                    } catch (Exception e) {
                        // last_used_at 更新失败不影响认证主链路
                    }
                }
                // 累计调用次数与当月用量（原子自增，跨月自动归零重计）；计数失败不阻断正常调用
                try {
                    com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper<ApiKey> counterUpdate =
                            new com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper<>();
                    counterUpdate.eq("id", key.getId())
                            .setSql("call_count = COALESCE(call_count, 0) + 1")
                            .setSql("monthly_used = CASE WHEN quota_month = '" + currentMonth
                                    + "' THEN COALESCE(monthly_used, 0) + 1 ELSE 1 END")
                            .setSql("quota_month = '" + currentMonth + "'");
                    apiKeyMapper.update(null, counterUpdate);
                } catch (Exception ignored) {
                    // 调用计数失败不影响认证主链路
                }
                filterChain.doFilter(request, response);
            } finally {
                TenantContext.clear();
                SecurityContextHolder.clearContext();
            }
        } finally {
            TenantContext.clear();
            SecurityContextHolder.clearContext();
        }
    }

    /** 精确白名单路由（同时兼容 /api/kb 与 /api/kbs，默认拒绝其余一切路径） */
    private static final java.util.regex.Pattern KB_LIST_RE =
            java.util.regex.Pattern.compile("^/api/(kb|kbs)$");
    private static final java.util.regex.Pattern KB_DOCS_RE =
            java.util.regex.Pattern.compile("^/api/(kb|kbs)/\\d+/documents$");
    private static final java.util.regex.Pattern KB_CHUNKS_RE =
            java.util.regex.Pattern.compile("^/api/(kb|kbs)/\\d+/documents/\\d+/chunks$");
    private static final java.util.regex.Pattern KB_FILE_RE =
            java.util.regex.Pattern.compile("^/api/(kb|kbs)/\\d+/documents/\\d+/file$");
    private static final java.util.regex.Pattern KB_SEARCH_RE =
            java.util.regex.Pattern.compile("^/api/(kb|kbs)/\\d+/search-debug$");

    public static boolean isAllowedRoute(String method, String uri, Set<String> scopes) {
        if (method == null || uri == null || scopes == null) return false;
        String m = method.toUpperCase(Locale.ROOT);
        String path = uri.length() > 1 && uri.endsWith("/") ? uri.substring(0, uri.length() - 1) : uri;
        if (scopes.contains(SCOPE_KB_READ) && ("GET".equals(m) || "HEAD".equals(m))) {
            if (KB_LIST_RE.matcher(path).matches() || KB_DOCS_RE.matcher(path).matches()
                    || KB_CHUNKS_RE.matcher(path).matches() || KB_FILE_RE.matcher(path).matches()) {
                return true;
            }
        }
        if (scopes.contains(SCOPE_KB_SEARCH) && "POST".equals(m) && KB_SEARCH_RE.matcher(path).matches()) {
            return true;
        }
        return scopes.contains(SCOPE_CHAT_STREAM) && "POST".equals(m) && "/api/chat/stream".equals(path);
    }

    private void writeError(HttpServletResponse response, int status, String message) throws IOException {
        if (response.isCommitted()) return;
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":" + status + ",\"message\":\"" + message + "\"}");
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
