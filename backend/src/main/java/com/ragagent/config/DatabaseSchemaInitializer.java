package com.ragagent.config;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.security.SecureRandom;

/**
 * 数据库 schema 幂等初始化 + 初始管理员账号创建（v2.8.0 / P2-12）。
 * 旧版本在 schema.sql 里内置了弱口令默认管理员种子（账号/密码相同且哈希写死），
 * 现改为：
 * - 仓储里不再保存任何默认密码；
 * - 仅当数据库中不存在任何管理员账号时才创建初始管理员：
 *   密码取 ADMIN_INIT_PASSWORD 环境变量；未设置则随机生成，且只在启动日志中打印一次；
 * - 已存在管理员（线上已有账号）时不做任何修改，避免覆盖生产数据。
 */
@Slf4j
@Order(1)
@Component
@RequiredArgsConstructor
public class DatabaseSchemaInitializer implements ApplicationRunner {

    private static final String DEFAULT_ADMIN_USERNAME = "xwtx";
    private static final int RANDOM_PASSWORD_LENGTH = 16;

    private final DataSource dataSource;
    private final JdbcTemplate jdbcTemplate;
    private final PasswordEncoder passwordEncoder;

    @Value("${ADMIN_INIT_PASSWORD:}")
    private String adminInitPassword;

    @Value("${ADMIN_INIT_USERNAME:}")
    private String adminInitUsername;

    @Override
    public void run(ApplicationArguments args) {
        try {
            ResourceDatabasePopulator populator = new ResourceDatabasePopulator();
            populator.addScript(new ClassPathResource("sql/schema.sql"));
            populator.setContinueOnError(true);
            populator.execute(dataSource);
            log.info("Database schema initialization check completed.");
        } catch (Exception e) {
            log.warn("Database schema initialization skipped or partial: {}", e.getMessage());
        }
        ensureInitialAdminAccount();
    }

    private void ensureInitialAdminAccount() {
        try {
            Long adminCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_user WHERE LOWER(role) = 'admin'", Long.class);
            if (adminCount != null && adminCount > 0) {
                // 已有管理员：不改动线上已有账号与密码
                return;
            }
            String username = adminInitUsername != null && !adminInitUsername.isBlank()
                    ? adminInitUsername.trim() : DEFAULT_ADMIN_USERNAME;
            Long existing = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_user WHERE username = ?", Long.class, username);
            if (existing != null && existing > 0) {
                // 已存在同名普通用户：仅提升为管理员，绝不重置其密码
                jdbcTemplate.update("UPDATE sys_user SET role = 'admin' WHERE username = ?", username);
                log.warn("检测到已存在用户 {} 但无管理员账号，已将其角色提升为 admin（密码保持不变，请登录后及时修改）", username);
                return;
            }
            boolean generated = adminInitPassword == null || adminInitPassword.isBlank();
            String password = generated ? randomPassword() : adminInitPassword;
            jdbcTemplate.update(
                    "INSERT INTO sys_user (username, password_hash, email, tenant_id, role, tenant_role, disabled) "
                            + "VALUES (?, ?, ?, 0, 'admin', 'OWNER', FALSE)",
                    username, passwordEncoder.encode(password), "admin@nexusrag.local");
            Long id = jdbcTemplate.queryForObject(
                    "SELECT id FROM sys_user WHERE username = ?", Long.class, username);
            if (id != null) {
                jdbcTemplate.update("UPDATE sys_user SET tenant_id = ? WHERE id = ?", id, id);
            }
            if (generated) {
                log.warn("已创建初始管理员账号「{}」，随机初始密码：{}（仅在本次启动日志输出一次，请登录后立即修改）",
                        username, password);
            } else {
                log.info("已创建初始管理员账号「{}」，密码取自 ADMIN_INIT_PASSWORD 环境变量", username);
            }
        } catch (Exception e) {
            log.warn("Initial admin account check skipped: {}", e.getMessage());
        }
    }

    private String randomPassword() {
        String chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
        SecureRandom random = new SecureRandom();
        StringBuilder sb = new StringBuilder(RANDOM_PASSWORD_LENGTH);
        for (int i = 0; i < RANDOM_PASSWORD_LENGTH; i++) {
            sb.append(chars.charAt(random.nextInt(chars.length())));
        }
        // 保证同时包含字母与数字（满足密码强度校验）
        sb.setCharAt(0, (char) ('A' + random.nextInt(26)));
        sb.setCharAt(1, (char) ('0' + random.nextInt(10)));
        return sb.toString();
    }
}
