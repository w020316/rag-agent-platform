package com.ragagent.ai;

import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.util.Locale;
import java.util.concurrent.TimeoutException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 上游模型/向量服务瞬时故障识别与 Retry-After 解析（v2.8.0）。
 * 只对「可重试」错误做退避重试/切换通道：429 限流、5xx 服务端异常、超时、连接失败。
 */
public final class UpstreamFailure {

    /** 匹配消息里的 Retry-After 提示（如 "Retry-After: 12"、"retry_after": 5） */
    private static final Pattern RETRY_AFTER = Pattern.compile(
            "(?i)retry[-_ ]?after[\"'\\s:：=]*?(\\d{1,7})");
    /** 匹配 HTTP 状态码（429 / 5xx） */
    private static final Pattern STATUS_429 = Pattern.compile("(?<!\\d)429(?!\\d)");
    private static final Pattern STATUS_5XX = Pattern.compile("(?<!\\d)5\\d{2}(?!\\d)");

    private UpstreamFailure() {
    }

    /** 仅依据（已小写的）错误文本判断是否属于可重试的瞬时错误 */
    public static boolean isRetryableText(String lower) {
        if (lower == null || lower.isBlank()) {
            return false;
        }
        if (STATUS_429.matcher(lower).find()
                || lower.contains("rate limit") || lower.contains("rpm limit")
                || lower.contains("tpm limit") || lower.contains("too many requests")
                || lower.contains("qps limit") || lower.contains("throttl")
                || lower.contains("quota exceeded")) {
            return true;
        }
        if (STATUS_5XX.matcher(lower).find()
                || lower.contains("service unavailable") || lower.contains("bad gateway")
                || lower.contains("gateway timeout") || lower.contains("internal server error")
                || lower.contains("overloaded") || lower.contains("temporarily unavailable")) {
            return true;
        }
        return lower.contains("timeout") || lower.contains("timed out")
                || lower.contains("connection reset") || lower.contains("connection refused")
                || lower.contains("connection closed") || lower.contains("upstream connect failed")
                || lower.contains("connect timed out") || lower.contains("read timed out");
    }

    /** 是否为应触发退避重试 / 通道切换的瞬时错误 */
    public static boolean isRetryable(Throwable error) {
        if (error == null) {
            return false;
        }
        int depth = 0;
        for (Throwable cur = error; cur != null && depth < 8; cur = cur.getCause(), depth++) {
            if (cur instanceof AiRoutingException) {
                // 故障转移层已经尝试过全部通道，不再重复计为单通道故障
                return false;
            }
            if (cur instanceof SocketTimeoutException || cur instanceof TimeoutException
                    || cur instanceof ConnectException || cur instanceof InterruptedIOException) {
                return true;
            }
            String msg = cur.getMessage();
            if (msg == null || msg.isBlank()) {
                continue;
            }
            String lower = msg.toLowerCase(Locale.ROOT);
            if (isRetryableText(lower)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 从异常链消息中解析 Retry-After（毫秒）。
     * 返回 -1 表示未提供；解析出的值不在此处封顶，由调用方按上限钳制。
     */
    public static long retryAfterMillis(Throwable error) {
        if (error == null) {
            return -1L;
        }
        int depth = 0;
        for (Throwable cur = error; cur != null && depth < 8; cur = cur.getCause(), depth++) {
            String msg = cur.getMessage();
            if (msg == null || msg.isBlank()) {
                continue;
            }
            Matcher matcher = RETRY_AFTER.matcher(msg);
            if (matcher.find()) {
                try {
                    long seconds = Long.parseLong(matcher.group(1));
                    if (seconds >= 0 && seconds <= 2_592_000L) {
                        // 最长 30 天，超出视为无效；具体冷却上限由 AiProviderRouter 钳制
                        return seconds * 1000L;
                    }
                } catch (NumberFormatException ignored) {
                    // 继续查找下一个
                }
            }
        }
        return -1L;
    }
}
