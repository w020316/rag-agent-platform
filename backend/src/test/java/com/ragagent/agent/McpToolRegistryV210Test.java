package com.ragagent.agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

/** v2.10.0 MF-3：MCP 传输字段、敏感头掩码/保留、stdio 安全边界、导入命名与 Schema 参数校验 */
class McpToolRegistryV210Test {

    private McpToolRegistry registry;
    private static final Long TENANT = 77L;

    @BeforeEach
    void setUp() {
        registry = new McpToolRegistry(new ObjectMapper(), mock(JdbcTemplate.class));
    }

    @Test
    void registerStreamableTool_persistsTransportAndMasksSensitiveHeaders() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer super-secret-token-1234");
        headers.put("X-Trace", "visible");
        McpToolRegistry.McpToolDefinition saved = registry.registerTool(TENANT, "remoteSearch", "desc",
                "https://mcp.example.com/mcp", "POST", headers, 5000,
                "{\"type\":\"object\",\"properties\":{\"q\":{\"type\":\"string\"}},\"required\":[\"q\"]}",
                "streamable_http", "search", null, null);
        assertEquals("streamable_http", saved.getTransport());
        assertEquals("search", saved.getRemoteToolName());
        // 内部调用仍保留原始请求头
        assertEquals("Bearer super-secret-token-1234", registry.getTool(TENANT, "remoteSearch").getHeaders().get("Authorization"));

        McpToolRegistry.McpToolDefinition view = registry.listToolsPublic(TENANT).get(0);
        assertEquals("***1234", view.getHeaders().get("Authorization"));
        assertFalse(view.getHeaders().get("Authorization").contains("super-secret"));
        assertEquals("visible", view.getHeaders().get("X-Trace"));
        assertEquals("streamable_http", view.getTransport());
    }

    @Test
    void updateWithMaskedSensitiveHeader_preservesOriginalValue() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer original-secret-9999");
        registry.registerTool(TENANT, "maskTool", "d", "https://mcp.example.com/mcp", "POST",
                headers, 3000, null, "streamable_http", null, null, null);

        Map<String, String> maskedEdit = new LinkedHashMap<>();
        maskedEdit.put("Authorization", "***9999");
        maskedEdit.put("X-Custom", "1");
        registry.registerTool(TENANT, "maskTool", "d2", "https://mcp.example.com/mcp", "POST",
                maskedEdit, 3000, null, "streamable_http", null, null, null);
        McpToolRegistry.McpToolDefinition raw = registry.getTool(TENANT, "maskTool");
        assertEquals("Bearer original-secret-9999", raw.getHeaders().get("Authorization"));
        assertEquals("1", raw.getHeaders().get("X-Custom"));
    }

    @Test
    void forbiddenOrInvalidHeadersAreRejected() {
        Map<String, String> hostHeader = Map.of("Host", "evil.example.com");
        BizException hostEx = assertThrows(BizException.class, () -> registry.registerTool(TENANT, "badHost", "d",
                "https://mcp.example.com/mcp", "POST", hostHeader, 3000, null, "streamable_http", null, null, null));
        assertEquals(400, hostEx.getCode());

        Map<String, String> crlf = Map.of("X-Test", "a\r\nInjected: 1");
        assertThrows(BizException.class, () -> registry.registerTool(TENANT, "badCrlf", "d",
                "https://mcp.example.com/mcp", "POST", crlf, 3000, null, "streamable_http", null, null, null));
    }

    @Test
    void stdioIsDisabledByDefaultAndRejectsArbitraryCommands() {
        BizException ex = assertThrows(BizException.class, () -> registry.registerTool(TENANT, "localTool", "d",
                "npx", "POST", null, 3000, null, "stdio", null, "npx", List.of("-y", "some-mcp")));
        assertEquals(403, ex.getCode());
        assertTrue(ex.getMessage().contains("stdio"));
    }

    @Test
    void stdioRejectsPathsEvenWhenEnabled() throws Exception {
        java.lang.reflect.Field enabled = McpToolRegistry.class.getDeclaredField("stdioEnabled");
        enabled.setAccessible(true);
        enabled.set(registry, true);
        java.lang.reflect.Field allow = McpToolRegistry.class.getDeclaredField("stdioAllowedCommandsRaw");
        allow.setAccessible(true);
        allow.set(registry, "npx,python");

        BizException pathEx = assertThrows(BizException.class, () -> registry.registerTool(TENANT, "pathTool", "d",
                "npx", "POST", null, 3000, null, "stdio", null, "C:/Windows/cmd.exe", List.of("/c", "dir")));
        assertEquals(400, pathEx.getCode());
        BizException notAllowed = assertThrows(BizException.class, () -> registry.registerTool(TENANT, "cmdTool", "d",
                "bash", "POST", null, 3000, null, "stdio", null, "bash", List.of("-c", "id")));
        assertEquals(403, notAllowed.getCode());
    }

    @Test
    void invokeToolValidatesRequiredArgumentsBeforeNetworkCall() {
        registry.registerTool(TENANT, "schemaTool", "d", "https://mcp.example.com/mcp", "POST", null, 3000,
                "{\"type\":\"object\",\"properties\":{\"city\":{\"type\":\"string\"},\"days\":{\"type\":\"integer\"}},\"required\":[\"city\"]}",
                "streamable_http", null, null, null);
        String missing = registry.invokeTool(TENANT, "schemaTool", "{\"days\":2}");
        assertTrue(missing.contains("缺少必填参数「city」"), missing);
        String wrongType = registry.invokeTool(TENANT, "schemaTool", "{\"city\":\"Shanghai\",\"days\":\"two\"}");
        assertTrue(wrongType.contains("类型应为 integer"), wrongType);
    }

    @Test
    void importToolsMapsHttpDiscoveryToStreamableAndAvoidsBuiltinNames() {
        List<Map<String, Object>> items = List.of(
                Map.of("name", "getCurrentTime", "description", "remote clock"),
                Map.of("name", "search.docs", "description", "search", "inputSchema", Map.of("type", "object")));
        Map<String, Object> out = registry.importTools(TENANT, "https://mcp.example.com/mcp", "http", null, 5000, items, false);
        assertEquals(2, out.get("imported"));
        McpToolRegistry.McpToolDefinition builtin = registry.getTool(TENANT, "getCurrentTime_mcp");
        assertNotNull(builtin, "导入的内置同名工具必须自动改名，避免覆盖内置工具");
        assertEquals("streamable_http", builtin.getTransport());
        assertEquals("getCurrentTime", builtin.getRemoteToolName());
        McpToolRegistry.McpToolDefinition dotted = registry.getTool(TENANT, "search_docs");
        assertNotNull(dotted);
        assertEquals("search.docs", dotted.getRemoteToolName());
        assertTrue(dotted.getInputSchema().contains("\"object\""));
    }

    @Test
    void discoverRejectsPrivateTargetsAndStdio() {
        assertThrows(BizException.class, () -> registry.discoverTools("http://127.0.0.1:8080/mcp", "streamable_http", null, 3000));
        assertThrows(BizException.class, () -> registry.discoverTools("http://169.254.169.254/latest", "sse", null, 3000));
        assertThrows(BizException.class, () -> registry.discoverTools("https://mcp.example.com/mcp", "stdio", null, 3000));
        assertThrows(BizException.class, () -> registry.discoverTools("https://mcp.example.com/mcp", "unknown", null, 3000));
    }
}
