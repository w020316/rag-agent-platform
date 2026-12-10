package com.ragagent.auth;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("sys_user")
public class SysUser {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String username;
    private String passwordHash;
    private String email;
    private Long tenantId;
    /** 用户角色：user / admin */
    private String role;
    /** 最后登录时间（管理员用户管理展示） */
    private LocalDateTime lastLoginAt;
    private LocalDateTime createdAt;
}
