package com.ragagent.agent;

import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.security.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/mcp/tools")
@RequiredArgsConstructor
public class McpToolController {

    private final McpToolRegistry mcpToolRegistry;

    @Data
    public static class RegisterMcpToolReq {
        @NotBlank(message = "工具名称不能为空")
        private String name;
        private String description;
        @NotBlank(message = "工具端点 URL 不能为空")
        private String endpointUrl;
        private String method = "POST";
        /** 自定义请求头（含鉴权头，如 Authorization），键值对形式（M-11） */
        private Map<String, String> headers;
        /** 调用超时时间（毫秒），1000~60000，默认 10000 */
        private Integer timeoutMs;
    }

    @Data
    public static class TestToolReq {
        /** 试运行入参（JSON 对象），可选 */
        private Map<String, Object> arguments;
    }

    @GetMapping
    public ApiResponse<List<McpToolRegistry.McpToolDefinition>> list() {
        // C-13：工具列表按租户隔离
        return ApiResponse.ok(mcpToolRegistry.listTools(TenantContext.getTenantId()));
    }

    @PostMapping
    public ApiResponse<McpToolRegistry.McpToolDefinition> register(@Valid @RequestBody RegisterMcpToolReq req) {
        Long tenantId = TenantContext.getTenantId();
        mcpToolRegistry.registerTool(tenantId, req.getName(), req.getDescription(), req.getEndpointUrl(),
                req.getMethod(), req.getHeaders(), req.getTimeoutMs());
        McpToolRegistry.McpToolDefinition created = mcpToolRegistry.getTool(tenantId, req.getName());
        if (created == null) {
            throw new BizException(500, "注册成功但读取工具信息失败，请刷新列表");
        }
        return ApiResponse.ok(created);
    }

    @PostMapping("/{name}/test")
    public ApiResponse<Map<String, Object>> test(@PathVariable String name,
                                                 @RequestBody(required = false) TestToolReq req) {
        Long tenantId = TenantContext.getTenantId();
        String result = mcpToolRegistry.testTool(tenantId, name,
                req != null && req.getArguments() != null ? serialize(req.getArguments()) : "{}");
        return ApiResponse.ok(Map.of(
                "name", name,
                "ok", !result.startsWith("调用工具") && !result.contains("失败"),
                "result", result));
    }

    private String serialize(Map<String, Object> arguments) {
        try {
            return new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(arguments);
        } catch (Exception e) {
            return "{}";
        }
    }

    @DeleteMapping("/{name}")
    public ApiResponse<Void> unregister(@PathVariable String name) {
        boolean removed = mcpToolRegistry.unregisterTool(TenantContext.getTenantId(), name);
        if (!removed) {
            throw new BizException(404, "MCP 工具不存在或无权限");
        }
        return ApiResponse.ok(null);
    }
}
