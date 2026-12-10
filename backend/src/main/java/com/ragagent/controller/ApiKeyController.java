package com.ragagent.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.auth.ApiKey;
import com.ragagent.auth.ApiKeyMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.security.ApiKeyAuthFilter;
import com.ragagent.security.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 开放 API Key 管理（缺失功能 M-12）：
 * 创建/查看/吊销 API Key，第三方以 X-API-Key 头调用平台接口（如 /api/kb、/api/conversations）。
 * 明文密钥仅在创建时返回一次。
 */
@RestController
@RequestMapping("/api/keys")
@RequiredArgsConstructor
public class ApiKeyController {

    private final ApiKeyMapper apiKeyMapper;

    @Data
    public static class CreateKeyReq {
        @NotBlank(message = "密钥名称不能为空")
        private String name;
    }

    @Data
    @AllArgsConstructor
    public static class ApiKeyItem {
        private Long id;
        private String name;
        private String keyPrefix;
        private Boolean revoked;
        private String lastUsedAt;
        private String createdAt;
    }

    @GetMapping
    public ApiResponse<List<ApiKeyItem>> list() {
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        List<ApiKey> keys = apiKeyMapper.selectList(new LambdaQueryWrapper<ApiKey>()
                .eq(ApiKey::getTenantId, tenantId)
                .eq(ApiKey::getUserId, userId)
                .orderByDesc(ApiKey::getId));
        return ApiResponse.ok(keys.stream().map(k -> new ApiKeyItem(
                k.getId(), k.getName(), k.getKeyPrefix(), k.getRevoked(),
                k.getLastUsedAt() != null ? k.getLastUsedAt().toString() : null,
                k.getCreatedAt() != null ? k.getCreatedAt().toString() : null
        )).collect(Collectors.toList()));
    }

    @PostMapping
    public ApiResponse<Map<String, Object>> create(@Valid @RequestBody CreateKeyReq req) {
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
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
        key.setName(req.getName().trim());
        key.setKeyPrefix(plainKey.substring(0, 12));
        key.setKeyHash(ApiKeyAuthFilter.sha256(plainKey));
        key.setRevoked(false);
        key.setCreatedAt(LocalDateTime.now());
        apiKeyMapper.insert(key);
        return ApiResponse.ok(Map.of(
                "id", key.getId(),
                "name", key.getName(),
                // 明文密钥仅此一次返回，请立即保存
                "apiKey", plainKey));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> revoke(@PathVariable Long id) {
        ApiKey key = apiKeyMapper.selectById(id);
        if (key == null || !key.getTenantId().equals(TenantContext.getTenantId())
                || !key.getUserId().equals(TenantContext.getUserId())) {
            throw new BizException(404, "API Key 不存在或无权限");
        }
        ApiKey update = new ApiKey();
        update.setId(id);
        update.setRevoked(true);
        apiKeyMapper.updateById(update);
        return ApiResponse.ok(null);
    }

    /** 永久删除已吊销的 Key（P2-19）：启用中的 Key 需先吊销，避免误删 */
    @DeleteMapping("/{id}/purge")
    public ApiResponse<Void> purge(@PathVariable Long id) {
        ApiKey key = apiKeyMapper.selectById(id);
        if (key == null || !key.getTenantId().equals(TenantContext.getTenantId())
                || !key.getUserId().equals(TenantContext.getUserId())) {
            throw new BizException(404, "API Key 不存在或无权限");
        }
        if (key.getRevoked() == null || !key.getRevoked()) {
            throw new BizException(400, "请先吊销该 Key 再删除");
        }
        apiKeyMapper.deleteById(id);
        return ApiResponse.ok(null);
    }
}
