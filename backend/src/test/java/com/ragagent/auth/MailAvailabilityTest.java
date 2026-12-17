package com.ragagent.auth;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class MailAvailabilityTest {

    @BeforeEach
    void setUp() {
        MailAvailability.reset();
    }

    @AfterEach
    void tearDown() {
        MailAvailability.reset();
    }

    @Test
    void unavailableWhenNotConfigured() {
        assertFalse(MailAvailability.isUsable(false));
        assertTrue(MailAvailability.isUsable(true));
    }

    @Test
    void failureEntersCooldownAndSuccessRecovers() {
        MailAvailability.markFailure();
        long now = System.currentTimeMillis();
        assertTrue(MailAvailability.recentlyFailed(now));
        assertFalse(MailAvailability.isUsable(true));
        assertFalse(MailAvailability.recentlyFailed(now + 10 * 60_000L));

        MailAvailability.markSuccess();
        assertFalse(MailAvailability.recentlyFailed(now));
        assertTrue(MailAvailability.isUsable(true));
    }
}
