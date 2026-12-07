package com.ragagent.auth;

import org.springframework.stereotype.Service;

import java.util.concurrent.ConcurrentHashMap;

@Service
public class LoginAttemptService {

    public static final int MAX_ATTEMPTS = 5;
    public static final long LOCK_DURATION_MS = 15 * 60 * 1000L;

    private static class AttemptRecord {
        int failures;
        long lockedUntilMs;
        long lastAttemptMs;
    }

    private final ConcurrentHashMap<String, AttemptRecord> attempts = new ConcurrentHashMap<>();

    public long getRemainingLockMinutes(String key, long nowMs) {
        if (key == null) return 0;
        AttemptRecord rec = attempts.get(key.toLowerCase());
        if (rec == null) return 0;
        synchronized (rec) {
            if (rec.lockedUntilMs > nowMs) {
                long remainingMs = rec.lockedUntilMs - nowMs;
                return Math.max(1L, (remainingMs + 59_999L) / 60_000L);
            }
            if (rec.lockedUntilMs > 0 && rec.lockedUntilMs <= nowMs) {
                rec.failures = 0;
                rec.lockedUntilMs = 0;
            }
            return 0;
        }
    }

    public int recordFailure(String key, long nowMs) {
        if (key == null) return MAX_ATTEMPTS;
        String normalized = key.toLowerCase();
        AttemptRecord rec = attempts.computeIfAbsent(normalized, k -> new AttemptRecord());
        int remaining;
        synchronized (rec) {
            if (rec.lockedUntilMs > 0 && rec.lockedUntilMs <= nowMs) {
                rec.failures = 0;
                rec.lockedUntilMs = 0;
            }
            if (nowMs - rec.lastAttemptMs > LOCK_DURATION_MS) {
                rec.failures = 0;
            }
            rec.failures++;
            rec.lastAttemptMs = nowMs;
            if (rec.failures >= MAX_ATTEMPTS) {
                rec.lockedUntilMs = nowMs + LOCK_DURATION_MS;
                remaining = 0;
            } else {
                remaining = MAX_ATTEMPTS - rec.failures;
            }
        }
        if (attempts.size() > 2000) {
            attempts.entrySet().removeIf(e -> {
                AttemptRecord r = e.getValue();
                synchronized (r) {
                    return nowMs - r.lastAttemptMs > LOCK_DURATION_MS && r.lockedUntilMs <= nowMs;
                }
            });
        }
        return remaining;
    }

    public void recordSuccess(String key) {
        if (key != null) {
            attempts.remove(key.toLowerCase());
        }
    }
}
