package com.ragagent.kb;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("kb_document")
public class KbDocument {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long kbId;
    private Long tenantId;
    private String fileName;
    private String fileType;
    private String status;
    private Integer chunkCount;
    /** 总切片数（切片完成后回写，用于进度条与预计剩余） */
    private Integer totalChunks;
    private String errorMessage;
    private LocalDateTime createdAt;
    /** 文档版本：同名词覆盖更新时递增 */
    private Integer version;
    private LocalDateTime updatedAt;
    /**
     * 原始文件内容留档（重建索引用）：不参与默认查询与 JSON 序列化。
     * v2.8.0：接口响应不再回传 fileContent（10MB 文件会被 base64 成 14MB 响应体）；
     * 原文件下载仍由 GET /{kbId}/documents/{docId}/file 从数据库单独读取。
     */
    @com.fasterxml.jackson.annotation.JsonIgnore
    @com.baomidou.mybatisplus.annotation.TableField(select = false)
    private byte[] fileContent;
}
