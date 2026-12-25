package com.ragagent.controller;

import com.ragagent.config.DatabaseSchemaInitializer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class HealthReadinessGateTest {

    @BeforeEach
    @AfterEach
    void resetStaticGate() {
        DatabaseSchemaInitializer.SCHEMA_READY.set(false);
    }

    @Test
    void healthShouldReturn503WhileInitializingAndLiveAlways200() {
        HealthController controller = new HealthController(mock(JdbcTemplate.class));
        DatabaseSchemaInitializer.SCHEMA_READY.set(false);

        assertEquals("UP", controller.live().get("status"));

        ResponseEntity<Map<String, Object>> resp = controller.health();
        assertEquals(503, resp.getStatusCode().value());
        assertNotNull(resp.getBody());
        assertEquals("INITIALIZING", resp.getBody().get("status"));
        assertEquals(503, resp.getBody().get("code"));

        DatabaseSchemaInitializer.SCHEMA_READY.set(true);
        ResponseEntity<Map<String, Object>> readyResp = controller.health();
        assertEquals(200, readyResp.getStatusCode().value());
        assertNotNull(readyResp.getBody());
        assertEquals("UP", readyResp.getBody().get("status"));
    }
}
