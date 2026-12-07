package com.ragagent.agent;

import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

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
    }

    @GetMapping
    public ApiResponse<List<McpToolRegistry.McpToolDefinition>> list() {
        return ApiResponse.ok(mcpToolRegistry.listTools());
    }

    @PostMapping
    public ApiResponse<McpToolRegistry.McpToolDefinition> register(@Valid @RequestBody RegisterMcpToolReq req) {
        mcpToolRegistry.registerTool(req.getName(), req.getDescription(), req.getEndpointUrl(), req.getMethod());
        return ApiResponse.ok(mcpToolRegistry.getTool(req.getName()));
    }

    @DeleteMapping("/{name}")
    public ApiResponse<Void> unregister(@PathVariable String name) {
        boolean removed = mcpToolRegistry.unregisterTool(name);
        if (!removed) {
            throw new BizException(404, "MCP 工具不存在");
        }
        return ApiResponse.ok(null);
    }
}
