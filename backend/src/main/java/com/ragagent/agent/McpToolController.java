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

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ragagent.observability.AuditService auditService;

    @Data
    public static class RegisterMcpToolReq {
        @NotBlank(message = "工具名称不能为空")
        @jakarta.validation.constraints.Pattern(
                regexp = "^[A-Za-z0-9_\\-\\u4e00-\\u9fa5]{1,64}$",
                message = "工具名称仅支持中英文、数字、下划线与短横线（1-64 位），不能包含空格或特殊符号")
        private String name;
        private String description;
        @NotBlank(message = "工具端点 URL 不能为空")
        private String endpointUrl;
        private String method = "POST";
        /** 自定义请求头（含鉴权头，如 Authorization），键值对形式（M-11）；回显时敏感值已掩码 */
        private Map<String, String> headers;
        /** 调用超时时间（毫秒），1000~60000，默认 10000 */
        private Integer timeoutMs;
        /** 参数 Schema（JSON Schema 格式 JSON 对象文本），描述工具入参定义 */
        private String inputSchema;
        /** 传输方式（MF-3）：http / streamable_http / sse / stdio，默认 http */
        private String transport;
        /** 远端 MCP 工具真实名称（多工具端点） */
        private String remoteToolName;
        /** stdio 启动命令（仅 transport=stdio） */
        private String command;
        /** stdio 启动参数（仅 transport=stdio） */
        private List<String> args;
    }

    @Data
    public static class TestToolReq {
        /** 试运行入参（JSON 对象），可选 */
        private Map<String, Object> arguments;
    }

    @Data
    public static class ToggleEnabledReq {
        /** 目标启用状态（P2-7） */
        private Boolean enabled;
    }

    @GetMapping
    public ApiResponse<List<McpToolRegistry.McpToolDefinition>> list() {
        // C-13：工具列表按租户隔离；敏感鉴权头掩码后回显
        return ApiResponse.ok(mcpToolRegistry.listToolsPublic(TenantContext.getTenantId()));
    }

    @PostMapping
    public ApiResponse<McpToolRegistry.McpToolDefinition> register(@Valid @RequestBody RegisterMcpToolReq req) {
        Long tenantId = TenantContext.getTenantId();
        McpToolRegistry.McpToolDefinition saved = mcpToolRegistry.registerTool(tenantId, req.getName(),
                req.getDescription(), req.getEndpointUrl(), req.getMethod(), req.getHeaders(), req.getTimeoutMs(),
                req.getInputSchema(), req.getTransport(), req.getRemoteToolName(), req.getCommand(), req.getArgs());
        audit("MCP_TOOL_CREATE", saved.getName(), "注册 MCP 工具「" + saved.getName() + "」");
        return ApiResponse.ok(mcpToolRegistry.toPublicView(saved));
    }

    /** 编辑已注册工具（P2-7）：名称不可变，其余字段原地更新，避免注销重建 */
    @PutMapping("/{name}")
    public ApiResponse<McpToolRegistry.McpToolDefinition> update(@PathVariable String name,
                                                                 @Valid @RequestBody RegisterMcpToolReq req) {
        Long tenantId = TenantContext.getTenantId();
        McpToolRegistry.McpToolDefinition existing = mcpToolRegistry.getTool(tenantId, name);
        if (existing == null) {
            throw new BizException(404, "MCP 工具不存在或无权限");
        }
        if (org.springframework.util.StringUtils.hasText(req.getName())
                && !req.getName().trim().equalsIgnoreCase(name.trim())) {
            throw new BizException(400, "工具名称不支持修改，请保持原名称或注销后重新注册");
        }
        McpToolRegistry.McpToolDefinition saved = mcpToolRegistry.registerTool(tenantId, name.trim(),
                req.getDescription(), req.getEndpointUrl(), req.getMethod(), req.getHeaders(), req.getTimeoutMs(),
                req.getInputSchema(), req.getTransport(), req.getRemoteToolName(), req.getCommand(), req.getArgs());
        audit("MCP_TOOL_UPDATE", name.trim(), "更新 MCP 工具「" + name.trim() + "」");
        return ApiResponse.ok(mcpToolRegistry.toPublicView(saved));
    }

    /** 启用/禁用工具（P2-7）：禁用后 Agent 不再加载或调用该工具 */
    @PatchMapping("/{name}/enabled")
    public ApiResponse<McpToolRegistry.McpToolDefinition> setEnabled(@PathVariable String name,
                                                                     @RequestBody ToggleEnabledReq req) {
        if (req == null || req.getEnabled() == null) {
            throw new BizException(400, "缺少 enabled 参数");
        }
        Long tenantId = TenantContext.getTenantId();
        mcpToolRegistry.setEnabled(tenantId, name, req.getEnabled());
        String label = req.getEnabled() ? "启用" : "停用";
        audit("MCP_TOOL_TOGGLE", name.trim(), label + " MCP 工具「" + name.trim() + "」");
        return ApiResponse.ok(mcpToolRegistry.toPublicView(mcpToolRegistry.getTool(tenantId, name)));
    }

    @PostMapping("/{name}/test")
    public ApiResponse<Map<String, Object>> test(@PathVariable String name,
                                                 @RequestBody(required = false) TestToolReq req) {
        Long tenantId = TenantContext.getTenantId();
        String result = mcpToolRegistry.testTool(tenantId, name,
                req != null && req.getArguments() != null ? serialize(req.getArguments()) : "{}");
        audit("MCP_TOOL_TEST", name.trim(), "试运行 MCP 工具「" + name.trim() + "」");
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
        audit("MCP_TOOL_DELETE", name, "删除 MCP 工具「" + name + "」");
        return ApiResponse.ok(null);
    }

    /** 仅记录工具名，绝不记录 headers 中的 token/Authorization 值 */
    private void audit(String action, String name, String detail) {
        if (auditService != null) {
            auditService.log(action, "MCP_TOOL", name, detail);
        }
    }
}
