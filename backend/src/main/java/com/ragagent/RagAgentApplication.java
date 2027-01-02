package com.ragagent;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

@EnableAsync
@EnableScheduling
@SpringBootApplication
public class RagAgentApplication {

    static {
        // 默认将 JVM 时区统一为 UTC：持久化与无时区 LocalDateTime 时间戳按 UTC 存储，前端按 UTC 解析后转浏览器本地时区展示。
        // 业务本地时间（如 AgentTools 获取当前时间）显式使用 app.timezone（Asia/Shanghai），不受此影响。
        // 如部署环境显式传入 -Dragagent.jvm.timezone=...（例如时区数据不完整的本地精简 PostgreSQL 测试库），则尊重该显式配置；
        // 否则无条件统一为 UTC（JVM 的 user.timezone 系统属性默认已有值，不能仅凭其非空判断跳过）。
        String explicitTz = System.getProperty("ragagent.jvm.timezone");
        if (explicitTz != null && !explicitTz.isBlank()) {
            System.setProperty("user.timezone", explicitTz);
            java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone(explicitTz));
        } else {
            System.setProperty("user.timezone", "UTC");
            java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("UTC"));
        }
    }

    public static void main(String[] args) {
        SpringApplication.run(RagAgentApplication.class, args);
    }
}
