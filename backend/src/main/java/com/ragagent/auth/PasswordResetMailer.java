package com.ragagent.auth;

import jakarta.mail.AuthenticationFailedException;
import org.eclipse.angus.mail.util.MailConnectException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

import java.net.ConnectException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * 邮件投递器：区分「SMTP 连接/鉴权通道故障」与「收件人地址/退信异常」。
 * 只有前者调用 MailAvailability.recordChannelFailure()（连续 3 次通道故障才熔断）；投递支持有界线程池异步执行。
 */
@Slf4j
@Component
public class PasswordResetMailer {

    private final ObjectProvider<JavaMailSender> mailSenderProvider;
    private final Executor mailExecutor;

    @Value("${spring.mail.host:}")
    private String mailHost;

    @Autowired
    public PasswordResetMailer(ObjectProvider<JavaMailSender> mailSenderProvider,
                              @Qualifier("mailTaskExecutor") Executor mailExecutor) {
        this.mailSenderProvider = mailSenderProvider;
        this.mailExecutor = mailExecutor;
    }

    /** 兼容直接单测构造：使用守护线程直接执行 */
    public PasswordResetMailer(ObjectProvider<JavaMailSender> mailSenderProvider) {
        this.mailSenderProvider = mailSenderProvider;
        this.mailExecutor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "test-mail-sender");
            t.setDaemon(true);
            return t;
        });
    }

    public boolean isMailConfigured() {
        JavaMailSender sender = mailSenderProvider.getIfAvailable();
        return mailHost != null && !mailHost.isBlank() && sender != null;
    }

    public boolean deliverNow(String to, String resetUrl) {
        String text = "请在 30 分钟内打开以下链接重置密码：\n" + resetUrl + "\n\n如非本人操作，请忽略本邮件。";
        return sendAndClassify(to, "NexusRAG 密码重置", text);
    }

    /** @return true 仅表示 SMTP 已接受该邮件；false 表示未配置或发送失败（保留兼容同步调用） */
    public boolean sendResetLink(String to, String resetUrl) {
        return deliverNow(to, resetUrl);
    }

    /** 管理员测试邮件：同步投递以反馈真实配置结果，收件人由 Controller 限定为当前管理员本人 */
    public boolean sendTestMailNow(String to) {
        return sendAndClassify(to, "NexusRAG SMTP 测试邮件",
                "这是一封来自 NexusRAG 管理控制台的测试邮件，说明当前 SMTP 通道可正常投递。");
    }

    public void sendResetLinkAsync(String to, String resetUrl) {
        String text = "请在 30 分钟内打开以下链接重置密码：\n" + resetUrl + "\n\n如非本人操作，请忽略本邮件。";
        submitMailTask(to, "NexusRAG 密码重置", text);
    }

    public void sendSimpleMailAsync(String to, String subject, String text) {
        submitMailTask(to, subject, text);
    }

    private void submitMailTask(String to, String subject, String text) {
        if (!isMailConfigured() || !MailAvailability.isAvailable()) {
            return;
        }
        try {
            mailExecutor.execute(() -> sendAndClassify(to, subject, text));
        } catch (RejectedExecutionException e) {
            log.warn("Mail async queue full, dropping mail task to={}: {}", maskEmail(to), e.getMessage());
        } catch (Exception e) {
            log.warn("Failed to submit async mail task: {}", e.getMessage());
        }
    }

    private boolean sendAndClassify(String to, String subject, String text) {
        JavaMailSender sender = mailSenderProvider.getIfAvailable();
        if (sender == null || !isMailConfigured()) {
            return false;
        }
        try {
            SimpleMailMessage mail = new SimpleMailMessage();
            mail.setTo(to);
            mail.setSubject(subject);
            mail.setText(text);
            sender.send(mail);
            MailAvailability.markSuccess();
            return true;
        } catch (Exception e) {
            String safeMsg = e.getMessage() != null ? e.getMessage().replace(to, maskEmail(to)) : "";
            if (isChannelFailure(e)) {
                MailAvailability.recordChannelFailure();
                log.warn("Mail channel failure to={}: {}", maskEmail(to), safeMsg);
            } else {
                // 收件人地址无效/退信等仅记日志，绝不污染全局 SMTP 通道熔断计数
                log.warn("Mail delivery rejected for recipient={} (not a channel failure): {}", maskEmail(to), safeMsg);
            }
            return false;
        }
    }

    static String maskEmail(String email) {
        if (email == null) return "unknown";
        int at = email.indexOf('@');
        if (at < 0) return "***";
        String local = email.substring(0, at);
        String prefix = local.length() <= 2 ? local.substring(0, 1) : local.substring(0, 2);
        return prefix + "***" + email.substring(at);
    }

    public static boolean isChannelFailure(Throwable e) {
        Throwable cur = e;
        while (cur != null) {
            if (cur instanceof MailAuthenticationException
                    || cur instanceof AuthenticationFailedException
                    || cur instanceof MailConnectException
                    || cur instanceof ConnectException
                    || cur instanceof java.net.SocketTimeoutException) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }
}
