package com.ragagent.common;

import com.ragagent.ai.AiRoutingException;
import com.ragagent.ai.UpstreamFailure;

import java.util.Locale;

/**
 * 上游模型/嵌入服务异常的友好化映射（严重 #1/#3 修复，v2.8.0 更新）：
 * 原始异常（如 dev.ai4j.openai4j.OpenAiHttpException: {"message":"RPM limit exceeded"}）
 * 不得直接透出给用户，统一转换为可理解的中文文案与恢复引导。
 *
 * v2.8.0：限流/5xx 文案不再承诺「约 1 分钟」这类不实恢复时长，
 * 改为说明「系统会退避重试并自动切换备用通道」，建议稍后重试或检查配额。
 */
public final class ModelErrorMessages {

    private ModelErrorMessages() {
    }

    public static String friendly(Throwable e) {
        if (e == null) {
            return "模型服务暂时不可用，请稍后重试";
        }
        // 故障转移层已生成含通道数的友好文案，直接透出
        Throwable cur = e;
        int depth = 0;
        StringBuilder sb = new StringBuilder();
        while (cur != null && depth < 8) {
            if (cur instanceof AiRoutingException routed) {
                return routed.getFriendlyMessage();
            }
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
        if (lower.contains("rpm limit") || lower.contains("tpm limit") || lower.contains("rate limit")
                || lower.contains("too many requests") || lower.contains("429") || lower.contains("qps limit")
                || lower.contains("throttl")) {
            return "上游模型服务限流中（请求过于频繁或配额受限），系统会自动退避重试并切换备用通道；"
                    + "请稍后重试，若持续出现请检查模型服务配额";
        }
        if (lower.contains("503") || lower.contains("service unavailable")
                || lower.contains("502") || lower.contains("bad gateway")
                || lower.contains("504") || lower.contains("gateway timeout")
                || lower.contains("500") || lower.contains("internal server error")
                || lower.contains("overloaded") || lower.contains("5xx")) {
            return "上游模型服务暂时不可用（服务端异常），系统会自动退避重试并切换备用通道，请稍后重试";
        }
        if (lower.contains("timeout") || lower.contains("timed out")) {
            return "模型服务响应超时，系统会自动重试或切换备用通道，请稍后重试";
        }
        if (lower.contains("401") || lower.contains("unauthorized") || lower.contains("invalid api key")
                || lower.contains("authentication")) {
            return "模型服务鉴权失败，请检查平台模型服务配置（API Key）";
        }
        if (lower.contains("quota") || lower.contains("insufficient balance") || lower.contains("余额")) {
            return "模型服务配额/余额不足，请联系管理员检查模型服务账户";
        }
        if (UpstreamFailure.isRetryableText(lower)) {
            return "上游模型服务暂时不可用，系统会自动退避重试并切换备用通道，请稍后重试";
        }
        if (lower.contains("connection") || lower.contains("unreachable") || lower.contains("econnrefused")) {
            return "无法连接模型服务，请稍后重试；若持续出现请联系管理员检查网络配置";
        }
        return "模型服务暂时不可用，请稍后重试";
    }
}
