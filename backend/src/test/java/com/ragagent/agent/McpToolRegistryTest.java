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
    private static final Long TENANT = 42L;

    @BeforeEach
    void setUp() {
        registry = new McpToolRegistry(new ObjectMapper(), mock(JdbcTemplate.class));
    }

    @Test
    void registerAndUnregisterTool_shouldManageRegistry() {
        registry.registerTool(TENANT, "weather", "Query weather", "https://api.example.com/mcp", "get", null, null, null);
        List<McpToolRegistry.McpToolDefinition> list = registry.listTools(TENANT);
        assertEquals(1, list.size());
        assertEquals("GET", list.get(0).getMethod());

        assertTrue(registry.unregisterTool(TENANT, "weather"));
        assertTrue(registry.listTools(TENANT).isEmpty());
    }

    @Test
    void tools_shouldBeIsolatedByTenant() {
        registry.registerTool(TENANT, "toolA", "A", "https://api.example.com/a", "POST", null, null, null);
        registry.registerTool(43L, "toolB", "B", "https://api.example.com/b", "POST", null, null, null);

        assertEquals(1, registry.listTools(TENANT).size());
        assertEquals("toolA", registry.listTools(TENANT).get(0).getName());
        assertNotNull(registry.getTool(TENANT, "toolA"));
        // 其他租户的工具对本租户不可见
        assertNull(registry.getTool(TENANT, "toolB"));
        // 其他租户不能注销本租户工具
        assertFalse(registry.unregisterTool(43L, "toolA"));
        assertTrue(registry.getTool(TENANT, "toolA") != null);
    }

    @Test
    void registerTool_shouldRejectNonHttpOrMetadataUrl() {
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "bad", "Bad scheme", "file:///etc/passwd", "POST", null, null, null));
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "ssrf", "Metadata", "http://169.254.169.254/latest/meta-data/", "GET", null, null, null));
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "lan10", "Private 10", "http://10.0.0.1:8080/hook", "POST", null, null, null));
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "lan172", "Private 172", "http://172.16.5.1/hook", "POST", null, null, null));
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "lan192", "Private 192", "http://192.168.1.1/hook", "POST", null, null, null));
    }

    @Test
    void registerTool_shouldValidateInputSchema() {
        // 非法 JSON 的 Schema 应被拒绝
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "schemaBad", "Bad schema", "https://api.example.com/x", "POST", null, null, "{not-json"));
        // 非 JSON 对象的 Schema 应被拒绝
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "schemaArr", "Array schema", "https://api.example.com/x", "POST", null, null, "[1,2]"));
        // 合法 Schema 应被接受并保留
        registry.registerTool(TENANT, "schemaOk", "Ok schema", "https://api.example.com/x", "POST", null, null,
                "{\"type\":\"object\",\"properties\":{\"city\":{\"type\":\"string\"}}}");
        assertEquals("{\"type\":\"object\",\"properties\":{\"city\":{\"type\":\"string\"}}}",
                registry.getTool(TENANT, "schemaOk").getInputSchema());
    }

    @Test
    void registerTool_shouldRejectTimeoutOutsideRange() {
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "tooShort", "Short", "https://api.example.com/t", "POST", null, 999, null));
        assertThrows(BizException.class, () ->
                registry.registerTool(TENANT, "tooLong", "Long", "https://api.example.com/t", "POST", null, 60_001, null));

        registry.registerTool(TENANT, "minOk", "Min", "https://api.example.com/t", "POST", null, 1000, null);
        registry.registerTool(TENANT, "maxOk", "Max", "https://api.example.com/t", "POST", null, 60_000, null);
        assertEquals(1000, registry.getTool(TENANT, "minOk").getTimeoutMs());
        assertEquals(60_000, registry.getTool(TENANT, "maxOk").getTimeoutMs());
    }
}
