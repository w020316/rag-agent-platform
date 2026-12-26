package com.ragagent.agent;

import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.security.TenantContext;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.List;
import java.util.Map;

/**
 * MCP 工具自动发现与批量导入（v2.10.0 MF-3）。
 * 只读成员（VIEWER）的 POST 请求会先被 TenantWriteGuardFilter 拦截返回 403。
 */
@RestController
@RequestMapping("/api/mcp")
@RequiredArgsConstructor
@Tag(name = "MCP Discovery", description = "MCP tools/list 自动发现与多工具批量导入")
public class McpDiscoveryController {

    private final McpToolRegistry mcpToolRegistry;

    @Autowired(required = false)
    private com.ragagent.observability.AuditService auditService;

    @Data
    public static class DiscoverReq {
        private String endpointUrl;
        /** http / streamable_http / sse（自动发现统一按 MCP 协议执行；stdio 不支持发现） */
        private String transport;
        private Map<String, String> headers;
        private Integer timeoutMs;
    }

    @Data
    public static class ImportToolItem {
        private String name;
        private String description;
        private Object inputSchema;
    }

    @Data
    public static class ImportReq {
        private String endpointUrl;
        private String transport;
        private Map<String, String> headers;
        private Integer timeoutMs;
        private List<ImportToolItem> tools;
        private Boolean overwrite;
    }

    @Operation(summary = "发现远端 MCP 工具（tools/list，支持游标分页）")
    @PostMapping("/discover")
    public ApiResponse<Map<String, Object>> discover(@RequestBody DiscoverReq req) {
        if (req == null) throw new BizException(400, "请求体不能为空");
        Map<String, Object> result = mcpToolRegistry.discoverTools(
                req.getEndpointUrl(), req.getTransport(), req.getHeaders(), req.getTimeoutMs());
        audit("MCP_TOOL_DISCOVER", hostOf(req.getEndpointUrl()),
                "发现远端 MCP 工具（" + ((List<?>) result.get("tools")).size() + " 个）");
        return ApiResponse.ok(result);
    }

    @Operation(summary = "批量导入所选远端工具为本地工具")
    @PostMapping("/import")
    public ApiResponse<Map<String, Object>> importTools(@RequestBody ImportReq req) {
        if (req == null) throw new BizException(400, "请求体不能为空");
        List<Map<String, Object>> items = new java.util.ArrayList<>();
        if (req.getTools() != null) {
            for (ImportToolItem item : req.getTools()) {
                if (item == null) continue;
                Map<String, Object> m = new java.util.LinkedHashMap<>();
                m.put("name", item.getName());
                m.put("description", item.getDescription());
                m.put("inputSchema", item.getInputSchema());
                items.add(m);
            }
        }
        Map<String, Object> result = mcpToolRegistry.importTools(TenantContext.getTenantId(),
                req.getEndpointUrl(), req.getTransport(), req.getHeaders(), req.getTimeoutMs(),
                items, Boolean.TRUE.equals(req.getOverwrite()));
        audit("MCP_TOOL_IMPORT", hostOf(req.getEndpointUrl()), "批量导入 MCP 工具 " + result.get("imported") + " 个");
        return ApiResponse.ok(result);
    }

    private String hostOf(String url) {
        if (!StringUtils.hasText(url)) return "";
        try {
            String host = URI.create(url.trim()).getHost();
            return host != null ? host : url.trim();
        } catch (Exception e) {
            return "mcp";
        }
    }

    private void audit(String action, String target, String detail) {
        if (auditService != null) {
            auditService.log(action, "MCP_TOOL", target, detail);
        }
    }
}
