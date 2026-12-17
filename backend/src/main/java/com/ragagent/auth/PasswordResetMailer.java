package com.ragagent.auth;

import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

/**
 * 找回密码邮件异步发送（A4）：同步发信会让「账号存在且有邮箱」的请求比不存在的账号慢数秒，
 * 可被用于枚举账号；改为异步后接口耗时与账号是否存在无关。
 */
@Component
@RequiredArgsConstructor
public class PasswordResetMailer {

    private final ObjectProvider<JavaMailSender> mailSenderProvider;

    @Async
    public void sendResetLink(String to, String resetUrl) {
        JavaMailSender sender = mailSenderProvider.getIfAvailable();
        if (sender == null) return;
        try {
            SimpleMailMessage mail = new SimpleMailMessage();
            mail.setTo(to);
            mail.setSubject("NexusRAG 密码重置");
            mail.setText("请在 30 分钟内打开以下链接重置密码：\n"
                    + resetUrl
                    + "\n\n如非本人操作，请忽略本邮件。");
            sender.send(mail);
            MailAvailability.markSuccess();
        } catch (Exception e) {
            MailAvailability.markFailure();
        }
    }
}
