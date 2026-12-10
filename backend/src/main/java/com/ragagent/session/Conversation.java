package com.ragagent.session;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("conversation")
public class Conversation {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long tenantId;
    private Long userId;
    private Long kbId;
    private String title;
    /** 置顶标记（M-9 对话管理增强） */
    private Boolean pinned;
    /** 公开分享 token，为空表示未分享 */
    private String shareToken;
    /** 分享有效期，为空表示永久有效 */
    private LocalDateTime shareExpiresAt;
    /** 分享访问密码哈希（SHA-256），不返回给前端 */
    @com.fasterxml.jackson.annotation.JsonIgnore
    private String sharePasswordHash;
    private Integer shareViewCount;
    private LocalDateTime shareLastViewedAt;
    /** 会话文件夹与标签 */
    private Long folderId;
    private String tag;
    private LocalDateTime createdAt;
}
