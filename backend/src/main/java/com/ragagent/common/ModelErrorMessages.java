package com.ragagent.common;

import java.util.Locale;

/**
 * 上游模型/嵌入服务异常的友好化映射（严重 #1/#3 修复）：
 * 原始异常（如 dev.ai4j.openai4j.OpenAiHttpException: {"message":"RPM limit exceeded"}）
 * 不得直接透出给用户，统一转换为可理解的中文文案与恢复引导。
 */
public final class ModelErrorMessages {

    private ModelErrorMessages() {
    }

    public static String friendly(Throwable e) {
        if (e == null) {
            return "模型服务暂时不可用，请稍后重试";
        }
        // 打平包装异常链，避免外层 RuntimeException 掩盖真实原因
        StringBuilder sb = new StringBuilder();
        Throwable cur = e;
        int depth = 0;
        while (cur != null && depth < 6) {
            if (cur.getMessage() != null) {
                sb.append(cur.getMessage()).append(' ');
            }
            cur = cur.getCause();
            depth++;
        }
        return friendly(sb.toString());
    }

    public static String friendly(String rawMessage) {
        if (rawMessage == null || rawMessage.isBlank()) {
            return "模型服务暂时不可用，请稍后重试";
        }
        String lower = rawMessage.toLowerCase(Locale.ROOT);
        if (lower.contains("rpm limit") || lower.contains("rate limit") || lower.contains("too many requests")
                || lower.contains("429") || lower.contains("qps limit") || lower.contains("throttl")) {
            return "上游模型服务限流中（请求过于频繁），请稍等约 1 分钟后重试；"
                    + "大文档索引期间更容易触发，若持续出现请检查模型服务配额";
        }
        if (lower.contains("timeout") || lower.contains("timed out")) {
            return "模型服务响应超时，请稍后重试";
        }
        if (lower.contains("401") || lower.contains("unauthorized") || lower.contains("invalid api key")
                || lower.contains("authentication")) {
            return "模型服务鉴权失败，请检查平台模型服务配置（API Key）";
        }
        if (lower.contains("quota") || lower.contains("insufficient balance") || lower.contains("余额")) {
            return "模型服务配额/余额不足，请联系管理员检查模型服务账户";
        }
        if (lower.contains("connection") || lower.contains("unreachable") || lower.contains("econnrefused")) {
            return "无法连接模型服务，请稍后重试；若持续出现请联系管理员检查网络配置";
        }
        return "模型服务暂时不可用，请稍后重试";
    }
}
