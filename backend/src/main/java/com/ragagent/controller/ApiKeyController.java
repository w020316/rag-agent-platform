package com.ragagent.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.auth.ApiKey;
import com.ragagent.auth.ApiKeyMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.observability.AuditService;
import com.ragagent.security.ApiKeyAuthFilter;
import com.ragagent.security.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 开放 API Key 管理（M-12）：创建/查看/吊销/删除 API Key。
 * 明文密钥仅在创建时返回一次；支持 scopes 白名单与过期时间。
 */
@RestController
@RequestMapping("/api/keys")
@RequiredArgsConstructor
public class ApiKeyController {

    private final ApiKeyMapper apiKeyMapper;

    @Autowired(required = false)
    private AuditService auditService;

    @Data
    public static class CreateKeyReq {
        @NotBlank(message = "密钥名称不能为空")
        private String name;
        /** 支持字符串数组或逗号分隔字符串；不传默认 kb:read,kb:search,chat:stream */
        private Object scopes;
        /** 有效天数 1~3650；null 表示不过期 */
        private Integer expiresInDays;
        /** 可选 ISO-8601 到期时间字符串（优先级低于 expiresInDays 若两者同时传则校验一致合法性） */
        private String expiresAt;
    }

    @Data
    public static class ApiKeyItem {
        private Long id;
        private String name;
        private String keyPrefix;
        private Boolean revoked;
        private String lastUsedAt;
        private String createdAt;
        private List<String> scopes;
        private String expiresAt;

        public ApiKeyItem(Long id, String name, String keyPrefix, Boolean revoked, String lastUsedAt, String createdAt) {
            this(id, name, keyPrefix, revoked, lastUsedAt, createdAt, List.of(), null);
        }

        public ApiKeyItem(Long id, String name, String keyPrefix, Boolean revoked, String lastUsedAt,
                          String createdAt, List<String> scopes, String expiresAt) {
            this.id = id;
            this.name = name;
            this.keyPrefix = keyPrefix;
            this.revoked = revoked;
            this.lastUsedAt = lastUsedAt;
            this.createdAt = createdAt;
            this.scopes = scopes;
            this.expiresAt = expiresAt;
        }
    }

    @GetMapping
    public ApiResponse<List<ApiKeyItem>> list() {
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        List<ApiKey> keys = apiKeyMapper.selectList(new LambdaQueryWrapper<ApiKey>()
                .eq(ApiKey::getTenantId, tenantId)
                .eq(ApiKey::getUserId, userId)
                .orderByDesc(ApiKey::getId));
        return ApiResponse.ok(keys.stream().map(this::toItem).toList());
    }

    @PostMapping
    public ApiResponse<Map<String, Object>> create(@Valid @RequestBody CreateKeyReq req) {
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        String name = req.getName() != null ? req.getName().trim() : "";
        if (name.isEmpty() || name.length() > 64) {
            throw new BizException(400, "密钥名称长度需为 1~64 个字符");
        }
        if (name.contains("<") || name.contains(">")) {
            throw new BizException(400, "名称不能包含 < 或 > 尖括号");
        }
        Set<String> scopeSet;
        try {
            scopeSet = ApiKeyAuthFilter.validateAndNormalizeScopes(req.getScopes());
        } catch (IllegalArgumentException e) {
            throw new BizException(400, e.getMessage());
        }
        LocalDateTime expiresAt = resolveExpiry(req);

        // 生成 nxr_ 前缀随机密钥（32 位十六进制）
        SecureRandom random = new SecureRandom();
        StringBuilder sb = new StringBuilder("nxr_");
        for (int i = 0; i < 32; i++) {
            sb.append("0123456789abcdef".charAt(random.nextInt(16)));
        }
        String plainKey = sb.toString();
        ApiKey key = new ApiKey();
        key.setTenantId(tenantId);
        key.setUserId(userId);
        key.setName(name);
        key.setKeyPrefix(plainKey.substring(0, 12));
        key.setKeyHash(ApiKeyAuthFilter.sha256(plainKey));
        key.setRevoked(false);
        key.setScopes(ApiKeyAuthFilter.joinScopes(scopeSet));
        key.setExpiresAt(expiresAt);
        key.setCreatedAt(LocalDateTime.now());
        apiKeyMapper.insert(key);
        if (auditService != null) {
            auditService.log("API_KEY_CREATE", "API_KEY", key.getId(), "创建 API Key「" + key.getName() + "」");
        }
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("id", key.getId());
        data.put("name", key.getName());
        data.put("keyPrefix", key.getKeyPrefix());
        data.put("apiKey", plainKey);
        data.put("scopes", List.copyOf(scopeSet));
        data.put("expiresAt", expiresAt != null ? expiresAt.toString() : null);
        data.put("revoked", false);
        data.put("createdAt", key.getCreatedAt().toString());
        return ApiResponse.ok(data);
    }

    private LocalDateTime resolveExpiry(CreateKeyReq req) {
        if (req.getExpiresInDays() != null) {
            int days = req.getExpiresInDays();
            if (days < 1 || days > 3650) {
                throw new BizException(400, "有效期天数需在 1~3650 之间");
            }
            return LocalDateTime.now().plusDays(days);
        }
        if (req.getExpiresAt() != null && !req.getExpiresAt().isBlank()) {
            try {
                LocalDateTime parsed = LocalDateTime.parse(req.getExpiresAt().trim());
                if (!parsed.isAfter(LocalDateTime.now())) {
                    throw new BizException(400, "过期时间必须晚于当前时间");
                }
                return parsed;
            } catch (DateTimeParseException e) {
                throw new BizException(400, "expiresAt 日期时间格式不正确");
            }
        }
        return null;
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> revoke(@PathVariable Long id) {
        ApiKey key = requireOwned(id);
        ApiKey update = new ApiKey();
        update.setId(id);
        update.setRevoked(true);
        apiKeyMapper.updateById(update);
        if (auditService != null) {
            auditService.log("API_KEY_REVOKE", "API_KEY", id,
                    "吊销 API Key「" + label(key) + "」");
        }
        return ApiResponse.ok(null);
    }

    /** 永久删除已吊销的 Key（P2-19）：启用中的 Key 需先吊销，避免误删 */
    @DeleteMapping("/{id}/purge")
    public ApiResponse<Void> purge(@PathVariable Long id) {
        ApiKey key = requireOwned(id);
        if (key.getRevoked() == null || !key.getRevoked()) {
            throw new BizException(400, "请先吊销该 Key 再删除");
        }
        apiKeyMapper.deleteById(id);
        if (auditService != null) {
            auditService.log("API_KEY_DELETE", "API_KEY", id,
                    "删除 API Key「" + label(key) + "」");
        }
        return ApiResponse.ok(null);
    }

    private ApiKey requireOwned(Long id) {
        ApiKey key = apiKeyMapper.selectById(id);
        if (key == null || !key.getTenantId().equals(TenantContext.getTenantId())
                || !key.getUserId().equals(TenantContext.getUserId())) {
            throw new BizException(404, "API Key 不存在或无权限");
        }
        return key;
    }

    private String label(ApiKey key) {
        return key.getName() != null && !key.getName().isBlank() ? key.getName() : key.getKeyPrefix();
    }

    private ApiKeyItem toItem(ApiKey k) {
        return new ApiKeyItem(
                k.getId(), k.getName(), k.getKeyPrefix(), k.getRevoked(),
                k.getLastUsedAt() != null ? k.getLastUsedAt().toString() : null,
                k.getCreatedAt() != null ? k.getCreatedAt().toString() : null,
                List.copyOf(ApiKeyAuthFilter.parseScopes(k.getScopes())),
                k.getExpiresAt() != null ? k.getExpiresAt().toString() : null);
    }
}
