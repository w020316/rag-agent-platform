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
