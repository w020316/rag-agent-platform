package com.ragagent.session;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName(value = "message", autoResultMap = true)
public class Message {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long conversationId;
    private String role;
    private String content;
    @TableField(typeHandler = JsonbStringTypeHandler.class)
    private String citations;
    @TableField(typeHandler = JsonbStringTypeHandler.class)
    private String toolCalls;
    /** 回答反馈：like / dislike，NULL 表示未反馈 */
    private String feedback;
    private LocalDateTime createdAt;
}
