package com.ragagent.common;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/** 审计日志等查询的日期参数显式校验，防止非法值进 SQL 触发 SQLState 22007 */
public final class DateParamUtils {

    private DateParamUtils() {
    }

    public static String validate(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String s = raw.trim();
        try {
            return LocalDate.parse(s).toString();
        } catch (Exception ignored) {
        }
        for (String pattern : new String[]{"yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss"}) {
            try {
                return LocalDateTime.parse(s, DateTimeFormatter.ofPattern(pattern))
                        .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
            } catch (Exception ignored) {
            }
        }
        throw new BizException(400, "日期格式不正确，请使用 yyyy-MM-dd");
    }
}
