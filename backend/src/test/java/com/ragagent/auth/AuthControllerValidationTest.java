package com.ragagent.auth;

import com.ragagent.common.BizException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class AuthControllerValidationTest {

    @Test
    void validatePasswordStrength_shouldRequireSixCharsWithLetterAndDigit() {
        assertDoesNotThrow(() -> AuthController.validatePasswordStrength("abc123"));
        assertThrows(BizException.class, () -> AuthController.validatePasswordStrength(null));
        assertThrows(BizException.class, () -> AuthController.validatePasswordStrength("ab12"));
        assertThrows(BizException.class, () -> AuthController.validatePasswordStrength("abcdef"));
        assertThrows(BizException.class, () -> AuthController.validatePasswordStrength("123456"));
    }

    @Test
    void validateEmail_shouldRejectBadFormatAndOverlongValue() {
        assertDoesNotThrow(() -> AuthController.validateEmail(null));
        assertDoesNotThrow(() -> AuthController.validateEmail("a@b.co"));
        assertThrows(BizException.class, () -> AuthController.validateEmail("not-an-email"));
        assertThrows(BizException.class, () -> AuthController.validateEmail("a b@c.com"));
        String tooLong = "a".repeat(120) + "@example.com";
        assertThrows(BizException.class, () -> AuthController.validateEmail(tooLong));
    }
}
