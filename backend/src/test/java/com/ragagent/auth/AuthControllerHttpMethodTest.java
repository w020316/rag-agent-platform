package com.ragagent.auth;

import org.junit.jupiter.api.Test;
import org.springframework.web.bind.annotation.GetMapping;

import java.lang.reflect.Method;
import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.*;

/**
 * P2-13 回归：登录/注册/找回/重置等敏感端点必须只接受 POST。
 * 前端在水合完成前提交表单会走浏览器原生 GET 提交（把账号密码带进 URL），
 * 后端必须保证 GET 不被路由接受（Spring 默认返回 405）。
 */
class AuthControllerHttpMethodTest {

    private static final String[] SENSITIVE_POST_METHODS = {
            "register", "login", "forgotPassword", "resetPassword"
    };

    @Test
    void sensitiveAuthEndpoints_shouldOnlyBeMappedToPost() {
        for (String methodName : SENSITIVE_POST_METHODS) {
            Method method = Arrays.stream(AuthController.class.getDeclaredMethods())
                    .filter(m -> m.getName().equals(methodName))
                    .findFirst()
                    .orElseThrow(() -> new AssertionError("未找到 AuthController#" + methodName));
            assertTrue(method.isAnnotationPresent(org.springframework.web.bind.annotation.PostMapping.class),
                    methodName + " 必须使用 @PostMapping");
            assertNull(method.getAnnotation(GetMapping.class),
                    methodName + " 不得额外声明 @GetMapping");
            // 请求体中的凭证字段通过 @RequestBody 接收（不会从查询参数读取密码）
            boolean hasRequestBody = Arrays.stream(method.getParameterAnnotations())
                    .flatMap(Arrays::stream)
                    .anyMatch(a -> a instanceof org.springframework.web.bind.annotation.RequestBody);
            assertTrue(hasRequestBody, methodName + " 必须通过 @RequestBody 接收凭证");
        }
    }
}
