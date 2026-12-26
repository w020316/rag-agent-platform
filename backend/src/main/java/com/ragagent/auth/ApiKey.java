package com.ragagent.auth;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 开放 API Key（M-12）：用于第三方以 X-API-Key 头调用平台开放接口。
 * 仅保存密钥哈希（SHA-256），明文仅在创建时返回一次。
 */
@Data
@TableName("api_key")
public class ApiKey {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long tenantId;
    private Long userId;
    private String name;
    /** 密钥前缀（nxr_ 开头前 12 位），用于列表展示识别 */
    private String keyPrefix;
    private String keyHash;
    private Boolean revoked;
    /** 授权范围（逗号分隔），默认 kb:read,kb:search,chat:stream */
    private String scopes;
    /** 过期时间，NULL 表示永不过期 */
    private LocalDateTime expiresAt;
    private LocalDateTime lastUsedAt;
    /** 累计调用次数（MF-6） */
    private Long callCount;
    /** 每月调用配额，NULL 表示不限 */
    private Integer monthlyQuota;
    /** 当月已调用次数（按 quota_month 归属月份） */
    private Integer monthlyUsed;
    /** 月度用量归属月份，格式 yyyy-MM */
    private String quotaMonth;
    private LocalDateTime createdAt;
}
