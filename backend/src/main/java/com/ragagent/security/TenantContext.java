package com.ragagent.security;

import lombok.AllArgsConstructor;
import lombok.Data;

public class TenantContext {

    @Data
    @AllArgsConstructor
    public static class UserPrincipal {
        private Long userId;
        private Long tenantId;
        private String username;
        /** 用户角色：user / admin（管理员控制台鉴权用） */
        private String role;

        public UserPrincipal(Long userId, Long tenantId, String username) {
            this(userId, tenantId, username, "user");
        }

        public boolean isAdmin() {
            return "admin".equals(role);
        }
    }

    private static final ThreadLocal<UserPrincipal> HOLDER = new ThreadLocal<>();

    public static void set(UserPrincipal principal) {
        HOLDER.set(principal);
    }

    public static UserPrincipal get() {
        return HOLDER.get();
    }

    public static Long getUserId() {
        UserPrincipal p = HOLDER.get();
        return p != null ? p.getUserId() : null;
    }

    public static Long getTenantId() {
        UserPrincipal p = HOLDER.get();
        return p != null ? p.getTenantId() : null;
    }

    public static void clear() {
        HOLDER.remove();
    }
}
