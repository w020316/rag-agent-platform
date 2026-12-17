package com.ragagent.auth;

/**
 * 邮件通道可用性记忆：SMTP 发送失败后进入冷却期，后续调用直接快速回退到复制链接/管理员重置，
 * 避免每次请求都等待连接/读写超时。成功发送后立即恢复。
 */
public final class MailAvailability {

    private static final long COOLDOWN_MS = 10 * 60_000L;
    private static volatile long lastFailureAt = 0L;

    private MailAvailability() {
    }

    public static boolean isUsable(boolean configured) {
        return configured && !recentlyFailed(System.currentTimeMillis());
    }

    public static boolean recentlyFailed(long nowMs) {
        long failedAt = lastFailureAt;
        return failedAt > 0 && nowMs - failedAt < COOLDOWN_MS;
    }

    public static void markSuccess() {
        lastFailureAt = 0L;
    }

    public static void markFailure() {
        lastFailureAt = System.currentTimeMillis();
    }

    public static void reset() {
        lastFailureAt = 0L;
    }
}
