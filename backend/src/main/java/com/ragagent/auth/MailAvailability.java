package com.ragagent.auth;

/**
 * 邮件通道可用性记忆：仅连续通道故障达到阈值（3 次）才进入冷却期；
 * 收件人退信/地址无效等单次异常由投递分类过滤，不污染全局通道状态。
 */
public final class MailAvailability {

    private static final long COOLDOWN_MS = 10 * 60_000L;
    private static final int FAILURE_THRESHOLD = 3;
    private static volatile long lastFailureAt = 0L;
    private static volatile int consecutiveFailures = 0;

    private MailAvailability() {
    }

    public static boolean isUsable(boolean configured) {
        return configured && isAvailable();
    }

    public static boolean isAvailable() {
        return !recentlyFailed(System.currentTimeMillis());
    }

    public static synchronized long cooldownRemainingSeconds() {
        long remaining = lastFailureAt + COOLDOWN_MS - System.currentTimeMillis();
        if (remaining <= 0) return 0L;
        return (remaining + 999) / 1000;
    }

    public static synchronized boolean recentlyFailed(long nowMs) {
        long failedAt = lastFailureAt;
        return failedAt > 0 && nowMs - failedAt < COOLDOWN_MS;
    }

    public static synchronized void markSuccess() {
        lastFailureAt = 0L;
        consecutiveFailures = 0;
    }

    /** 直接将通道标记为不可用并进入冷却期（供管理员确认故障或旧调用方使用） */
    public static synchronized void markFailure() {
        consecutiveFailures = FAILURE_THRESHOLD;
        lastFailureAt = System.currentTimeMillis();
    }

    /** 投递链路记录一次通道级故障；连续 3 次才熔断进入冷却，冷却期结束后重新计数 */
    public static synchronized void recordChannelFailure() {
        long now = System.currentTimeMillis();
        if (lastFailureAt > 0 && now - lastFailureAt >= COOLDOWN_MS) {
            consecutiveFailures = 0;
            lastFailureAt = 0L;
        }
        consecutiveFailures++;
        if (consecutiveFailures >= FAILURE_THRESHOLD) {
            lastFailureAt = now;
        }
    }

    public static synchronized void reset() {
        lastFailureAt = 0L;
        consecutiveFailures = 0;
    }
}
