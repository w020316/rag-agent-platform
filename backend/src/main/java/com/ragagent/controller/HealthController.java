package com.ragagent.controller;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/health")
@RequiredArgsConstructor
public class HealthController {

    private final JdbcTemplate jdbcTemplate;

    /** 进程存活探针：不查数据库，供冷启动/保活使用 */
    @GetMapping("/live")
    public Map<String, String> live() {
        return Map.of("status", "UP");
    }

    @GetMapping
    public org.springframework.http.ResponseEntity<Map<String, Object>> health() {
        if (!com.ragagent.config.DatabaseSchemaInitializer.isSchemaReady()) {
            Map<String, Object> initializing = new LinkedHashMap<>();
            initializing.put("status", "INITIALIZING");
            initializing.put("code", 503);
            initializing.put("message", "数据库结构初始化中，请稍候");
            initializing.put("service", "rag-agent-backend");
            initializing.put("timestamp", Instant.now().toString());
            return org.springframework.http.ResponseEntity.status(503).body(initializing);
        }
        String dbStatus = "UP";
        boolean dbFailed = false;
        try {
            jdbcTemplate.queryForObject("SELECT 1", Integer.class);
        } catch (Exception e) {
            dbStatus = "DOWN";
            dbFailed = true;
        }
        boolean up = "UP".equals(dbStatus);
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", up ? "UP" : "DOWN");
        res.put("service", "rag-agent-backend");
        res.put("db", dbStatus);
        if (dbFailed) {
            // 不暴露 SQL、Hikari 连接串或内网地址等内部异常细节
            res.put("dbError", "数据库连接暂时不可用");
        }
        res.put("timestamp", Instant.now().toString());
        return org.springframework.http.ResponseEntity
                .status(up ? 200 : 503)
                .body(res);
    }
}
