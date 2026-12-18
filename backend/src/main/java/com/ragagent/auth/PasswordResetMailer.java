package com.ragagent.auth;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/**
 * 找回密码邮件发送：返回 SMTP 是否真正接受（v2.8.0 / P3-14）。
 * 旧实现为 @Async void，接口在发信尚未完成/失败时也会返回 emailSent=true，SMTP 抖动时误报「已发送」。
 * 现改为同步发送并返回真实结果：只有 JavaMailSender#send 未抛异常才返回 true；
 * 发送失败会触发 MailAvailability 冷却，后续请求快速回退到管理员重置通道。
 * 说明：防账号枚举依赖「账号是否存在/是否绑定邮箱/发送结果」统一返回相同文案，
 * 不依赖异步耗时差（由 AuthController 统一文案与状态码兜底）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class PasswordResetMailer {

    private final ObjectProvider<JavaMailSender> mailSenderProvider;

    /** @return true 仅表示 SMTP 已接受该邮件；false 表示未配置或发送失败 */
    public boolean sendResetLink(String to, String resetUrl) {
        JavaMailSender sender = mailSenderProvider.getIfAvailable();
        if (sender == null) {
            return false;
        }
        try {
            SimpleMailMessage mail = new SimpleMailMessage();
            mail.setTo(to);
            mail.setSubject("NexusRAG 密码重置");
            mail.setText("请在 30 分钟内打开以下链接重置密码：\n"
                    + resetUrl
                    + "\n\n如非本人操作，请忽略本邮件。");
            sender.send(mail);
            MailAvailability.markSuccess();
            return true;
        } catch (Exception e) {
            MailAvailability.markFailure();
            log.warn("Password reset mail delivery failed: {}", e.getMessage());
            return false;
        }
    }
}
