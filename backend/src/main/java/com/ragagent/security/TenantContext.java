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
        /** 租户内角色：OWNER / ADMIN / MEMBER / VIEWER */
        private String tenantRole;

        public UserPrincipal(Long userId, Long tenantId, String username, String role) {
            this(userId, tenantId, username, role, "OWNER");
        }

        public boolean isAdmin() {
            return "admin".equals(role);
        }

        /** 是否可管理租户成员/邀请：全局管理员或租户 OWNER / ADMIN */
        public boolean isTenantManager() {
            return isAdmin() || "OWNER".equals(tenantRole) || "ADMIN".equals(tenantRole);
        }

        public boolean isTenantOwner() {
            return isAdmin() || "OWNER".equals(tenantRole);
        }

        /** 只读成员：禁止写操作 */
        public boolean isViewer() {
            return "VIEWER".equals(tenantRole);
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
