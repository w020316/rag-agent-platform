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
    /** 租户内角色：OWNER / ADMIN / MEMBER / VIEWER */
    private String tenantRole;
    /** 账号是否禁用：禁用后禁止登录且现有 Token 失效 */
    private Boolean disabled;
    /** 最后登录时间（管理员用户管理展示） */
    private LocalDateTime lastLoginAt;
    /** 昵称与头像（头像为内置预设标识，如 cat / robot） */
    private String nickname;
    private String avatar;
    /** 成员在所属租户内的部门与备注档案（MF-5） */
    private String department;
    private String note;
    private LocalDateTime createdAt;
}
