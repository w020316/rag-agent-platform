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

    @Test
    void validateUsername_shouldEnforceWhitelist() {
        assertDoesNotThrow(() -> AuthController.validateUsername("alice"));
        assertDoesNotThrow(() -> AuthController.validateUsername("张三_01"));
        assertDoesNotThrow(() -> AuthController.validateUsername("dev.user-1"));
        assertDoesNotThrow(() -> AuthController.validateUsername("ab"));

        // 长度边界
        assertThrows(BizException.class, () -> AuthController.validateUsername("a"));
        assertThrows(BizException.class, () -> AuthController.validateUsername("a".repeat(33)));
        assertThrows(BizException.class, () -> AuthController.validateUsername(null));
        assertThrows(BizException.class, () -> AuthController.validateUsername("   "));
        // 特殊字符 / XSS 载荷
        assertThrows(BizException.class, () -> AuthController.validateUsername("<script>alert(1)</script>"));
        assertThrows(BizException.class, () -> AuthController.validateUsername("bad name"));
        assertThrows(BizException.class, () -> AuthController.validateUsername("a';DROP TABLE"));
        assertThrows(BizException.class, () -> AuthController.validateUsername("emoji😀"));
    }
}
