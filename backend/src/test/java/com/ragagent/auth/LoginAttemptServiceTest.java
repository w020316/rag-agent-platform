package com.ragagent.auth;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class LoginAttemptServiceTest {

    @Test
    void recordFailure_shouldLockAfterMaxAttemptsAndResetOnSuccess() {
        LoginAttemptService service = new LoginAttemptService();
        long now = 1_000_000L;

        for (int i = 1; i < LoginAttemptService.MAX_ATTEMPTS; i++) {
            int remaining = service.recordFailure("Alice", now);
            assertEquals(LoginAttemptService.MAX_ATTEMPTS - i, remaining);
            assertEquals(0L, service.getRemainingLockMinutes("alice", now));
        }

        int afterLock = service.recordFailure("alice", now);
        assertEquals(0, afterLock);
        assertTrue(service.getRemainingLockMinutes("ALICE", now) > 0);

        assertEquals(0L, service.getRemainingLockMinutes("alice", now + LoginAttemptService.LOCK_DURATION_MS + 1));

        service.recordFailure("bob", now);
        service.recordSuccess("bob");
        assertEquals(LoginAttemptService.MAX_ATTEMPTS - 1, service.recordFailure("bob", now));
    }
}
