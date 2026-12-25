package com.ragagent.observability;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("rag_trace")
public class RagTrace {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long tenantId;
    private Long userId;
    private Long conversationId;
    private Long kbId;
    private String query;
    private String retrievedChunkIds;
    private String rerankScores;
    private Long latencyMs;
    private Integer tokenUsage;
    private String kbName;
    private String answerPreview;
    private Long retrievalMs;
    private Long ttftMs;
    private String toolCallsJson;
    private LocalDateTime createdAt;
}
