package com.ragagent.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.ragagent.auth.ApiKey;
import com.ragagent.auth.ApiKeyMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.observability.AuditService;
import com.ragagent.security.ApiKeyAuthFilter;
import com.ragagent.security.TenantContext;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 开放 API Key 管理（M-12 / MF-6）：创建/查看/编辑/吊销/删除 API Key。
 * 明文密钥仅在创建时返回一次；支持 scopes 白名单、过期时间调整与按月调用配额。
 */
@Tag(name = "API Key 管理", description = "开放 API Key 创建、查询、编辑、吊销与删除（明文仅在创建时返回一次）")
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
        /** 可选 ISO-8601 到期时间字符串（支持带 Z、±HH:mm 偏移或无时区的 UTC 时间） */
        private String expiresAt;
        /** 可选每月调用配额（正整数，null 表示不限） */
        private Integer monthlyQuota;
    }

    @Data
    public static class UpdateKeyReq {
        /** 新名称（1~128 字符）；不传表示不修改 */
        private String name;
        /** 权限范围子集（kb:read, kb:search, chat:stream），数组或逗号分隔字符串；不传表示不修改 */
        private Object scopes;
        /** 到期时间（ISO-8601 带 Z / ±HH:mm 或 UTC 无时区时间）；显式 null 或空串表示清除为永不过期；不传表示不修改 */
        private JsonNode expiresAt;
        /** 每月调用配额（正整数）；显式 null 或空串表示不限；不传表示不修改 */
        private JsonNode monthlyQuota;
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
        private Long callCount;
        private Integer monthlyQuota;
        private Integer monthlyUsed;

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
            this.callCount = 0L;
            this.monthlyUsed = 0;
        }
    }

    @Operation(summary = "查询我的 API Key 列表", description = "返回当前用户在当前租户下的 API Key 数组（含 scopes、有效期、调用次数与月度配额）")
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

    @Operation(summary = "创建 API Key", description = "生成 nxr_ 前缀随机密钥，明文仅在本次响应返回；支持 scopes、有效期与 monthlyQuota")
    @PostMapping
    public ApiResponse<Map<String, Object>> create(@Valid @RequestBody CreateKeyReq req) {
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        String name = validateName(req.getName(), 64);
        Set<String> scopeSet;
        try {
            scopeSet = ApiKeyAuthFilter.validateAndNormalizeScopes(req.getScopes());
        } catch (IllegalArgumentException e) {
            throw new BizException(400, e.getMessage());
        }
        LocalDateTime expiresAt = resolveExpiry(req);
        Integer monthlyQuota = validateMonthlyQuota(req.getMonthlyQuota());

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
        key.setMonthlyQuota(monthlyQuota);
        key.setCallCount(0L);
        key.setMonthlyUsed(0);
        key.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC));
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
        data.put("lastUsedAt", null);
        data.put("callCount", 0L);
        data.put("monthlyQuota", monthlyQuota);
        data.put("monthlyUsed", 0);
        data.put("createdAt", key.getCreatedAt().toString());
        return ApiResponse.ok(data);
    }

    @Operation(summary = "更新 API Key", description = "修改名称、权限范围、到期时间或每月配额；已吊销的 Key 不可修改或复活")
    @PutMapping("/{id}")
    public ApiResponse<ApiKeyItem> update(@PathVariable Long id, @RequestBody UpdateKeyReq req) {
        ApiKey key = requireOwned(id);
        if (Boolean.TRUE.equals(key.getRevoked())) {
            throw new BizException(400, "已吊销的 API Key 不能修改或恢复，请重新创建");
        }
        if (req == null) {
            throw new BizException(400, "缺少更新参数");
        }
        UpdateWrapper<ApiKey> updateWrapper = new UpdateWrapper<>();
        updateWrapper.eq("id", key.getId());
        boolean changed = false;

        if (req.getName() != null) {
            String newName = validateName(req.getName(), 128);
            updateWrapper.set("name", newName);
            key.setName(newName);
            changed = true;
        }
        if (req.getScopes() != null) {
            Set<String> scopeSet;
            try {
                scopeSet = ApiKeyAuthFilter.validateAndNormalizeScopes(req.getScopes());
            } catch (IllegalArgumentException e) {
                throw new BizException(400, e.getMessage());
            }
            String joined = ApiKeyAuthFilter.joinScopes(scopeSet);
            updateWrapper.set("scopes", joined);
            key.setScopes(joined);
            changed = true;
        }
        if (req.getExpiresAt() != null) {
            LocalDateTime newExpiry = parseOptionalExpiryNode(req.getExpiresAt());
            // UpdateWrapper.set 会显式写入 null（用于清除有效期为永久），不受实体非空策略影响
            updateWrapper.set("expires_at", newExpiry);
            key.setExpiresAt(newExpiry);
            changed = true;
        }
        if (req.getMonthlyQuota() != null) {
            Integer newQuota = parseOptionalQuotaNode(req.getMonthlyQuota());
            updateWrapper.set("monthly_quota", newQuota);
            key.setMonthlyQuota(newQuota);
            changed = true;
        }

        if (changed) {
            apiKeyMapper.update(null, updateWrapper);
            if (auditService != null) {
                auditService.log("API_KEY_UPDATE", "API_KEY", id,
                        "更新 API Key「" + label(key) + "」（名称/权限/有效期/配额）");
            }
        }
        return ApiResponse.ok(toItem(key));
    }

    private String validateName(String raw, int maxLen) {
        String name = raw != null ? raw.trim() : "";
        if (name.isEmpty() || name.length() > maxLen) {
            throw new BizException(400, "密钥名称长度需为 1~" + maxLen + " 个字符");
        }
        if (name.contains("<") || name.contains(">")) {
            throw new BizException(400, "名称不能包含 < 或 > 尖括号");
        }
        return name;
    }

    private Integer validateMonthlyQuota(Integer monthlyQuota) {
        if (monthlyQuota == null) return null;
        if (monthlyQuota < 1) {
            throw new BizException(400, "每月调用配额 monthlyQuota 需为正整数（不限制请传 null）");
        }
        return monthlyQuota;
    }

    private LocalDateTime resolveExpiry(CreateKeyReq req) {
        if (req.getExpiresInDays() != null) {
            int days = req.getExpiresInDays();
            if (days < 1 || days > 3650) {
                throw new BizException(400, "有效期天数需在 1~3650 之间");
            }
            return LocalDateTime.now(ZoneOffset.UTC).plusDays(days);
        }
        if (req.getExpiresAt() != null && !req.getExpiresAt().isBlank()) {
            return parseFutureExpiry(req.getExpiresAt());
        }
        return null;
    }

    /** 兼容带 Z、带 ±HH:mm 偏移与不带时区的 ISO-8601 时间，统一转为 UTC LocalDateTime */
    static LocalDateTime parseFutureExpiry(String raw) {
        String s = raw != null ? raw.trim().replace(' ', 'T') : "";
        if (s.isEmpty()) {
            throw new BizException(400, "expiresAt 日期时间格式不正确");
        }
        LocalDateTime parsed = tryParseToUtcLocalDateTime(s);
        if (parsed == null) {
            throw new BizException(400, "expiresAt 日期时间格式不正确（支持 ISO-8601，如 2027-01-01T12:00:00Z）");
        }
        if (!parsed.isAfter(LocalDateTime.now(ZoneOffset.UTC))) {
            throw new BizException(400, "过期时间必须晚于当前时间");
        }
        return parsed;
    }

    private static LocalDateTime tryParseToUtcLocalDateTime(String s) {
        try {
            if (s.endsWith("Z") || s.endsWith("z")) {
                return LocalDateTime.ofInstant(Instant.parse(s), ZoneOffset.UTC);
            }
            // 形如 2027-01-01T12:00:00+08:00 或 -05:00 的偏移时间
            if (s.length() > 10 && (s.lastIndexOf('+') > 10 || s.lastIndexOf('-') > 10)) {
                return OffsetDateTime.parse(s).toInstant().atZone(ZoneOffset.UTC).toLocalDateTime();
            }
            // 无时区字符串兼容旧客户端语义：按服务端本地时区解释后转 UTC（生产 JVM 默认 UTC，等价于按 UTC 解释）
            return LocalDateTime.parse(s).atZone(java.time.ZoneId.systemDefault())
                    .withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private LocalDateTime parseOptionalExpiryNode(JsonNode node) {
        if (node.isNull()) {
            return null;
        }
        if (!node.isTextual()) {
            throw new BizException(400, "expiresAt 必须是 ISO-8601 时间字符串或 null");
        }
        String text = node.asText().trim();
        if (text.isEmpty()) {
            return null;
        }
        return parseFutureExpiry(text);
    }

    private Integer parseOptionalQuotaNode(JsonNode node) {
        if (node.isNull()) {
            return null;
        }
        if (node.isTextual() && node.asText().isBlank()) {
            return null;
        }
        if (!node.isNumber() || !node.isIntegralNumber()) {
            throw new BizException(400, "monthlyQuota 必须为正整数（JSON Number）或 null");
        }
        long val = node.asLong();
        if (val < 1 || val > Integer.MAX_VALUE) {
            throw new BizException(400, "monthlyQuota 需为 1~" + Integer.MAX_VALUE + " 之间的正整数");
        }
        return (int) val;
    }

    @Operation(summary = "吊销 API Key", description = "吊销后立即失效（不可通过 PUT 恢复）")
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
    @Operation(summary = "永久删除已吊销的 API Key", description = "仅允许删除已吊销的 Key，启用中的 Key 需先吊销")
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
        ApiKeyItem item = new ApiKeyItem(
                k.getId(), k.getName(), k.getKeyPrefix(), k.getRevoked(),
                k.getLastUsedAt() != null ? k.getLastUsedAt().toString() : null,
                k.getCreatedAt() != null ? k.getCreatedAt().toString() : null,
                List.copyOf(ApiKeyAuthFilter.parseScopes(k.getScopes())),
                k.getExpiresAt() != null ? k.getExpiresAt().toString() : null);
        item.setCallCount(k.getCallCount() != null ? k.getCallCount() : 0L);
        item.setMonthlyQuota(k.getMonthlyQuota());
        item.setMonthlyUsed(k.getMonthlyUsed() != null ? k.getMonthlyUsed() : 0);
        return item;
    }
}
