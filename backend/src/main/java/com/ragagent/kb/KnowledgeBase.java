package com.ragagent.kb;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("knowledge_base")
public class KnowledgeBase {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long tenantId;
    private Long ownerId;
    private String name;
    private String description;
    /** 分块大小（字符），200~2000，默认 500（M-4 高级配置） */
    private Integer chunkSize;
    /** 分块重叠（字符），0~chunkSize/2，默认 80 */
    private Integer chunkOverlap;
    private LocalDateTime createdAt;

    /** 文档数量（列表聚合展示用，非表字段） */
    @TableField(exist = false)
    private Long documentCount;
}
