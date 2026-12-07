package com.ragagent.agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class McpToolRegistryTest {

    private McpToolRegistry registry;

    @BeforeEach
    void setUp() {
        registry = new McpToolRegistry(new ObjectMapper(), mock(JdbcTemplate.class));
    }

    @Test
    void registerAndUnregisterTool_shouldManageRegistry() {
        registry.registerTool("weather", "Query weather", "https://api.example.com/mcp", "get");
        List<McpToolRegistry.McpToolDefinition> list = registry.listTools();
        assertEquals(1, list.size());
        assertEquals("GET", list.get(0).getMethod());

        assertTrue(registry.unregisterTool("weather"));
        assertTrue(registry.listTools().isEmpty());
    }

    @Test
    void registerTool_shouldRejectNonHttpOrMetadataUrl() {
        assertThrows(BizException.class, () ->
                registry.registerTool("bad", "Bad scheme", "file:///etc/passwd", "POST"));
        assertThrows(BizException.class, () ->
                registry.registerTool("ssrf", "Metadata", "http://169.254.169.254/latest/meta-data/", "GET"));
        assertThrows(BizException.class, () ->
                registry.registerTool("lan10", "Private 10", "http://10.0.0.1:8080/hook", "POST"));
        assertThrows(BizException.class, () ->
                registry.registerTool("lan172", "Private 172", "http://172.16.5.1/hook", "POST"));
        assertThrows(BizException.class, () ->
                registry.registerTool("lan192", "Private 192", "http://192.168.1.1/hook", "POST"));
    }
}
