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

    @GetMapping
    public org.springframework.http.ResponseEntity<Map<String, Object>> health() {
        String dbStatus = "UP";
        String dbError = null;
        try {
            jdbcTemplate.queryForObject("SELECT 1", Integer.class);
        } catch (Exception e) {
            dbStatus = "DOWN";
            dbError = e.getMessage();
        }
        boolean up = "UP".equals(dbStatus);
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", up ? "UP" : "DOWN");
        res.put("service", "rag-agent-backend");
        res.put("db", dbStatus);
        if (dbError != null) {
            res.put("dbError", dbError);
        }
        res.put("timestamp", Instant.now().toString());
        return org.springframework.http.ResponseEntity
                .status(up ? 200 : 503)
                .body(res);
    }
}
