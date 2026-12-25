package com.ragagent.agent;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * MCP 工具注册中心（C-13 租户隔离重构）：
 * 1. 工具按 (tenantId, name) 隔离，租户只能查看/调用/注销自己注册的工具；
 * 2. 支持自定义请求头（含鉴权）、超时时间（M-11）；
 * 3. 调用失败信息本地化，不直接暴露英文异常原文（C-8）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class McpToolRegistry {

    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbcTemplate;

    /** tenantId:name -> definition */
    private final Map<String, McpToolDefinition> registry = new ConcurrentHashMap<>();
    private final Map<Long, Boolean> loadedTenants = new ConcurrentHashMap<>();
    private final Map<Long, Object> tenantLoadLocks = new ConcurrentHashMap<>();

    private static final List<String> BUILTIN_TOOL_NAMES = List.of(
            "getCurrentTime", "getKnowledgeBaseStats", "listMcpTools", "callMcpTool");

    @Data
    @AllArgsConstructor
    public static class McpToolDefinition {
        private String name;
        private String description;
        private String endpointUrl;
        private String method;
        private Map<String, String> headers;
        private Integer timeoutMs;
        /** 是否启用（P2-7）：禁用后 Agent 不再加载/调用 */
        private Boolean enabled;
        /** 参数 Schema（JSON Schema 文本）：Agent 据此构造调用参数 */
        private String inputSchema;
    }

    private static String key(Long tenantId, String name) {
        return tenantId + ":" + (name == null ? "" : name.trim().toLowerCase());
    }

    /**
     * 按租户懒加载持久化工具：避免启动期同步查库拖慢冷启动、或在 schema 初始化前查询失败后内存永久为空。
     * 查询成功才标记 loaded；表中不存在的内存新工具保留，内存已有同名工具不被覆盖。
     */
    public void ensureTenantLoaded(Long tenantId) {
        if (tenantId == null || Boolean.TRUE.equals(loadedTenants.get(tenantId))) {
            return;
        }
        Object lock = tenantLoadLocks.computeIfAbsent(tenantId, k -> new Object());
        synchronized (lock) {
            if (Boolean.TRUE.equals(loadedTenants.get(tenantId))) {
                return;
            }
            try {
                List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                        "SELECT tenant_id, name, description, endpoint_url, method, headers, timeout_ms, enabled, input_schema "
                                + "FROM mcp_tool WHERE tenant_id = ?", tenantId);
                if (rows != null) {
                    for (Map<String, Object> row : rows) {
                        McpToolDefinition def = new McpToolDefinition(
                                (String) row.get("name"),
                                row.get("description") != null ? (String) row.get("description") : "",
                                (String) row.get("endpoint_url"),
                                (String) row.get("method"),
                                parseHeadersJson((String) row.get("headers")),
                                row.get("timeout_ms") != null ? ((Number) row.get("timeout_ms")).intValue() : 10000,
                                row.get("enabled") == null || Boolean.TRUE.equals(row.get("enabled")),
                                (String) row.get("input_schema"));
                        registry.putIfAbsent(key(tenantId, def.getName()), def);
                    }
                }
                loadedTenants.put(tenantId, true);
            } catch (Exception e) {
                log.warn("Load persisted MCP tools for tenant {} failed (will retry next time): {}", tenantId, e.getMessage());
            }
        }
    }

    public void registerTool(Long tenantId, String name, String description, String endpointUrl,
                             String method, Map<String, String> headers, Integer timeoutMs, String inputSchema) {
        if (!StringUtils.hasText(name) || !StringUtils.hasText(endpointUrl)) {
            throw new IllegalArgumentException("MCP tool name and endpointUrl must not be blank");
        }
        String normalizedName = name.trim();
        validateToolName(normalizedName);
        ensureTenantLoaded(tenantId);
        String normalizedMethod = StringUtils.hasText(method) ? method.trim().toUpperCase() : "POST";
        String normalizedUrl = endpointUrl.trim();
        validateEndpointUrl(normalizedUrl);
        if (timeoutMs != null && (timeoutMs < 1000 || timeoutMs > 60_000)) {
            throw new BizException(400, "调用超时需在 1000 到 60000 毫秒之间，当前值：" + timeoutMs);
        }
        int normalizedTimeout = timeoutMs != null ? timeoutMs : 10_000;
        if (!"GET".equals(normalizedMethod) && !"POST".equals(normalizedMethod)) {
            throw new BizException(400, "MCP 工具仅支持 GET / POST 方法");
        }
        // 参数 Schema 必须是合法 JSON 对象（JSON Schema），否则 Agent 无法据此构造参数
        String normalizedSchema = null;
        if (StringUtils.hasText(inputSchema)) {
            try {
                com.fasterxml.jackson.databind.JsonNode node = objectMapper.readTree(inputSchema);
                if (!node.isObject()) {
                    throw new BizException(400, "参数 Schema 必须是 JSON 对象（JSON Schema 格式）");
                }
                normalizedSchema = objectMapper.writeValueAsString(node);
            } catch (BizException e) {
                throw e;
            } catch (Exception e) {
                throw new BizException(400, "参数 Schema 不是合法的 JSON，请检查格式");
            }
        }
        String headersJson = serializeHeaders(headers);

        try {
            jdbcTemplate.update(
                    "INSERT INTO mcp_tool (tenant_id, name, description, endpoint_url, method, headers, timeout_ms, input_schema) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
                            + "ON CONFLICT (tenant_id, name) DO UPDATE SET "
                            + "description = EXCLUDED.description, "
                            + "endpoint_url = EXCLUDED.endpoint_url, "
                            + "method = EXCLUDED.method, "
                            + "headers = EXCLUDED.headers, "
                            + "timeout_ms = EXCLUDED.timeout_ms, "
                            + "input_schema = EXCLUDED.input_schema",
                    tenantId, normalizedName,
                    description != null ? description.trim() : "",
                    normalizedUrl,
                    normalizedMethod,
                    headersJson,
                    normalizedTimeout,
                    normalizedSchema);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Failed to save MCP tool {} for tenant {}: {}", normalizedName, tenantId, e.getMessage());
            throw new BizException(500, "保存 MCP 工具失败，请稍后重试");
        }

        // 编辑已有工具时保留原启停状态，避免修改参数意外把禁用工具重新启用
        McpToolDefinition previous = registry.get(key(tenantId, normalizedName));
        boolean enabled = previous == null || !Boolean.FALSE.equals(previous.getEnabled());
        registry.put(key(tenantId, normalizedName), new McpToolDefinition(
                normalizedName,
                description != null ? description.trim() : "",
                normalizedUrl,
                normalizedMethod,
                headers,
                normalizedTimeout,
                enabled,
                normalizedSchema
        ));
    }

    /** 启用/禁用工具（P2-7）：同步数据库与内存注册表 */
    public void setEnabled(Long tenantId, String name, boolean enabled) {
        McpToolDefinition def = getTool(tenantId, name);
        if (def == null) {
            throw new BizException(404, "MCP 工具不存在或无权限");
        }
        try {
            jdbcTemplate.update("UPDATE mcp_tool SET enabled = ? WHERE tenant_id = ? AND LOWER(name) = LOWER(?)",
                    enabled, tenantId, name.trim());
        } catch (Exception e) {
            log.warn("Failed to persist MCP tool enabled state: {}", e.getMessage());
            throw new BizException(500, "更新工具状态失败，请稍后重试");
        }
        def.setEnabled(enabled);
    }

    public boolean unregisterTool(Long tenantId, String name) {
        if (!StringUtils.hasText(name)) {
            return false;
        }
        ensureTenantLoaded(tenantId);
        String normalized = name.trim();
        boolean removed = registry.remove(key(tenantId, normalized)) != null;
        try {
            jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = ? AND LOWER(name) = LOWER(?)", tenantId, normalized);
        } catch (Exception e) {
            log.warn("Failed to delete MCP tool from database: {}", e.getMessage());
        }
        return removed;
    }

    private void validateEndpointUrl(String endpointUrl) {
        URI uri;
        try {
            uri = new URI(endpointUrl);
        } catch (URISyntaxException e) {
            throw new BizException(400, "工具端点 URL 格式不正确");
        }
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw new BizException(400, "工具端点 URL 仅支持 http/https 协议");
        }
        String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
        if (host.isEmpty()
                || "localhost".equals(host) || host.endsWith(".localhost")
                || "127.0.0.1".equals(host) || "0.0.0.0".equals(host)
                || host.startsWith("169.254.")
                || host.startsWith("10.")
                || host.startsWith("192.168.")
                || isRfc1918172(host)
                || "[::1]".equals(host)) {
            throw new BizException(400, "工具端点不允许指向本机、内网或云元数据地址");
        }
    }

    private boolean isRfc1918172(String host) {
        if (!host.startsWith("172.")) {
            return false;
        }
        String[] parts = host.split("\\.");
        if (parts.length < 2) {
            return false;
        }
        try {
            int second = Integer.parseInt(parts[1]);
            return second >= 16 && second <= 31;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    public List<McpToolDefinition> listTools(Long tenantId) {
        ensureTenantLoaded(tenantId);
        String prefix = tenantId + ":";
        List<McpToolDefinition> result = new ArrayList<>();
        registry.forEach((k, v) -> {
            if (k.startsWith(prefix)) {
                result.add(v);
            }
        });
        result.sort((a, b) -> a.getName().compareToIgnoreCase(b.getName()));
        return result;
    }

    /** 仅返回已启用的工具：Agent 侧不应看到或调用被禁用的工具（P2-7） */
    public List<McpToolDefinition> listEnabledTools(Long tenantId) {
        List<McpToolDefinition> enabled = new ArrayList<>();
        for (McpToolDefinition def : listTools(tenantId)) {
            if (!Boolean.FALSE.equals(def.getEnabled())) {
                enabled.add(def);
            }
        }
        return enabled;
    }

    public McpToolDefinition getTool(Long tenantId, String name) {
        if (!StringUtils.hasText(name)) {
            return null;
        }
        ensureTenantLoaded(tenantId);
        return registry.get(key(tenantId, name));
    }

    private void validateToolName(String normalizedName) {
        if (normalizedName.length() < 1 || normalizedName.length() > 64) {
            throw new BizException(400, "工具名称长度需为 1~64 个字符");
        }
        if (normalizedName.contains("<") || normalizedName.contains(">")) {
            throw new BizException(400, "名称不能包含 < 或 > 尖括号");
        }
        if (!normalizedName.matches("^[A-Za-z0-9_\\-\\u4e00-\\u9fa5]{1,64}$")) {
            throw new BizException(400, "工具名称仅支持中英文、数字、下划线与短横线（1-64 位），不能包含空格或特殊符号");
        }
        for (String builtin : BUILTIN_TOOL_NAMES) {
            if (builtin.equalsIgnoreCase(normalizedName)) {
                throw new BizException(400, "工具名称与内置工具冲突，请更换名称");
            }
        }
    }

    /** 试运行/健康检查（M-11）：传入示例参数调用一次并返回结果摘要 */
    public String testTool(Long tenantId, String name, String argumentsJson) {
        McpToolDefinition def = getTool(tenantId, name);
        if (def == null) {
            throw new BizException(404, "MCP 工具不存在或无权限");
        }
        if (Boolean.FALSE.equals(def.getEnabled())) {
            throw new BizException(400, "工具「" + def.getName() + "」已被禁用，请先启用后再试运行");
        }
        return invokeTool(tenantId, name, argumentsJson);
    }

    public String invokeTool(Long tenantId, String toolName, String argumentsJson) {
        McpToolDefinition def = getTool(tenantId, toolName);
        if (def == null) {
            return "未找到名为「" + toolName + "」的已注册 MCP 工具。";
        }
        if (Boolean.FALSE.equals(def.getEnabled())) {
            return "工具「" + toolName + "」当前已被禁用，无法调用。可在 MCP 工具页启用后重试。";
        }

        try {
            Map<String, Object> arguments = StringUtils.hasText(argumentsJson)
                    ? objectMapper.readValue(argumentsJson, new TypeReference<>() {})
                    : Map.of();

            int timeout = def.getTimeoutMs() != null ? def.getTimeoutMs() : 10_000;
            RestTemplate restTemplate = buildRestTemplate(timeout);
            HttpHeaders headers = new HttpHeaders();
            if (!"GET".equalsIgnoreCase(def.getMethod())) {
                headers.setContentType(MediaType.APPLICATION_JSON);
            }
            applyCustomHeaders(headers, def.getHeaders());

            ResponseEntity<String> response;
            if ("GET".equalsIgnoreCase(def.getMethod())) {
                UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(def.getEndpointUrl());
                for (Map.Entry<String, Object> entry : arguments.entrySet()) {
                    if (entry.getValue() != null) {
                        builder.queryParam(entry.getKey(), String.valueOf(entry.getValue()));
                    }
                }
                // 显式 UTF-8 编码，避免参数含中文/空格/特殊字符时构建 URI 失败
                java.net.URI uri;
                try {
                    uri = builder.build().encode(java.nio.charset.StandardCharsets.UTF_8).toUri();
                } catch (IllegalArgumentException encodeError) {
                    uri = builder.build(false).toUri();
                }
                response = restTemplate.exchange(
                        uri,
                        org.springframework.http.HttpMethod.GET,
                        new HttpEntity<Void>(headers),
                        String.class);
            } else {
                Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("jsonrpc", "2.0");
                payload.put("id", System.currentTimeMillis());
                payload.put("method", "tools/call");
                payload.put("params", Map.of(
                        "name", def.getName(),
                        "arguments", arguments
                ));
                response = restTemplate.postForEntity(
                        def.getEndpointUrl(),
                        new HttpEntity<>(payload, headers),
                        String.class
                );
            }

            if (!StringUtils.hasText(response.getBody())) {
                return "";
            }
            JsonNode root = objectMapper.readTree(response.getBody());
            if (root.has("error")) {
                return "MCP 工具调用返回错误: " + root.get("error").toString();
            }
            if (root.has("result")) {
                JsonNode result = root.get("result");
                return result.isTextual() ? result.asText() : result.toString();
            }
            return response.getBody();
        } catch (org.springframework.web.client.RestClientResponseException e) {
            String body = e.getResponseBodyAsString();
            log.warn("Failed to invoke MCP tool {}: HTTP {} body={}", toolName, e.getRawStatusCode(), body);
            return localizeInvokeError(toolName, e, e.getRawStatusCode(), body);
        } catch (Exception e) {
            log.warn("Failed to invoke MCP tool {}: {}", toolName, e.getMessage());
            return localizeInvokeError(toolName, e, null, null);
        }
    }

    /** 调用失败信息本地化（C-8）：不把英文异常原文直接抛给用户面板；保留 HTTP 状态与上游响应片段便于排障 */
    private String localizeInvokeError(String toolName, Exception e, Integer httpStatus, String responseBody) {
        String msg = e.getMessage() != null ? e.getMessage().toLowerCase() : "";
        String detail = "";
        if (httpStatus != null) {
            detail = "（HTTP " + httpStatus + "）";
        }
        if (responseBody != null && !responseBody.isBlank()) {
            String trimmed = responseBody.trim();
            if (trimmed.length() > 300) trimmed = trimmed.substring(0, 300) + "...";
            detail += " 上游响应：" + trimmed.replaceAll("\\s+", " ");
        }
        if (httpStatus != null) {
            if (httpStatus == 401) {
                return "调用工具「" + toolName + "」失败：目标服务返回 401 未授权，请检查工具的自定义请求头中的鉴权配置（如 Authorization）。" + detail;
            }
            if (httpStatus == 403) {
                return "调用工具「" + toolName + "」失败：目标服务返回 403 拒绝访问，请确认该端点允许当前来源访问或补充 API Key 等鉴权头。" + detail;
            }
            if (httpStatus == 404) {
                return "调用工具「" + toolName + "」失败：目标端点返回 404，端点 URL 可能已失效，请检查后重新注册。" + detail;
            }
            if (httpStatus == 429) {
                return "调用工具「" + toolName + "」失败：目标服务限流（429），公共 API 可能达到调用上限，请稍后重试。" + detail;
            }
            if (httpStatus == 400 || httpStatus == 405 || httpStatus == 422) {
                return "调用工具「" + toolName + "」失败：目标服务返回 " + httpStatus + "，请检查请求方法（GET/POST）与参数/JSON-RPC 格式是否正确。" + detail;
            }
            return "调用工具「" + toolName + "」失败：目标服务返回 " + httpStatus + "。" + detail;
        }
        if (msg.contains("401") || msg.contains("unauthorized")) {
            return "调用工具「" + toolName + "」失败：目标服务返回 401 未授权，请检查工具的自定义请求头中的鉴权配置（如 Authorization）。";
        }
        if (msg.contains("403") || msg.contains("forbidden")) {
            return "调用工具「" + toolName + "」失败：目标服务返回 403 拒绝访问，请确认该端点允许当前来源访问或补充 API Key 等鉴权头。";
        }
        if (msg.contains("404") || msg.contains("not found")) {
            return "调用工具「" + toolName + "」失败：目标端点返回 404，端点 URL 可能已失效，请检查后重新注册。";
        }
        if (msg.contains("429") || msg.contains("rate") || msg.contains("too many")) {
            return "调用工具「" + toolName + "」失败：目标服务限流（429），公共 API 可能达到调用上限，请稍后重试。";
        }
        if (msg.contains("timeout") || msg.contains("timed out") || e instanceof java.net.SocketTimeoutException) {
            return "调用工具「" + toolName + "」失败：请求超时，可在工具配置中调大超时时间后重试。";
        }
        if (msg.contains("connect") || msg.contains("unknownhost") || msg.contains("unreachable")) {
            return "调用工具「" + toolName + "」失败：无法连接到目标服务，请检查端点 URL 与网络可达性。";
        }
        if (e instanceof com.fasterxml.jackson.core.JsonProcessingException || msg.contains("json")) {
            return "调用工具「" + toolName + "」失败：参数不是合法的 JSON，请检查入参格式。";
        }
        if (e instanceof IllegalArgumentException) {
            return "调用工具「" + toolName + "」失败：请求参数或端点 URL 不合法（" + e.getMessage() + "）。";
        }
        return "调用工具「" + toolName + "」失败：目标服务响应异常，请稍后重试或检查工具配置。";
    }

    private RestTemplate buildRestTemplate(int timeoutMs) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(timeoutMs);
        factory.setReadTimeout(timeoutMs);
        return new RestTemplate(factory);
    }

    private void applyCustomHeaders(HttpHeaders target, Map<String, String> custom) {
        if (custom == null) {
            return;
        }
        for (Map.Entry<String, String> entry : custom.entrySet()) {
            if (StringUtils.hasText(entry.getKey()) && entry.getValue() != null) {
                target.set(entry.getKey().trim(), entry.getValue());
            }
        }
    }

    private String serializeHeaders(Map<String, String> headers) {
        if (headers == null || headers.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(headers);
        } catch (Exception e) {
            return null;
        }
    }

    private Map<String, String> parseHeadersJson(String json) {
        if (!StringUtils.hasText(json)) {
            return null;
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return null;
        }
    }
}
