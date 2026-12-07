package com.ragagent.agent;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import jakarta.annotation.PostConstruct;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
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

@Slf4j
@Component
@RequiredArgsConstructor
public class McpToolRegistry {

    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbcTemplate;
    private final RestTemplate restTemplate = new RestTemplate();
    private final Map<String, McpToolDefinition> registry = new ConcurrentHashMap<>();

    @Data
    @AllArgsConstructor
    public static class McpToolDefinition {
        private String name;
        private String description;
        private String endpointUrl;
        private String method;
    }

    @PostConstruct
    public void loadPersistedTools() {
        try {
            List<McpToolDefinition> persisted = jdbcTemplate.query(
                    "SELECT name, description, endpoint_url, method FROM mcp_tool",
                    (rs, rowNum) -> new McpToolDefinition(
                            rs.getString("name"),
                            rs.getString("description"),
                            rs.getString("endpoint_url"),
                            rs.getString("method")));
            if (persisted != null) {
                for (McpToolDefinition tool : persisted) {
                    registry.put(tool.getName(), tool);
                }
                log.info("Loaded {} persisted MCP tools", registry.size());
            }
        } catch (Exception e) {
            log.warn("Skip loading persisted MCP tools: {}", e.getMessage());
        }
    }

    public void registerTool(String name, String description, String endpointUrl) {
        registerTool(name, description, endpointUrl, "POST");
    }

    public void registerTool(String name, String description, String endpointUrl, String method) {
        if (!StringUtils.hasText(name) || !StringUtils.hasText(endpointUrl)) {
            throw new IllegalArgumentException("MCP tool name and endpointUrl must not be blank");
        }
        String normalizedName = name.trim();
        String normalizedMethod = StringUtils.hasText(method) ? method.trim().toUpperCase() : "POST";
        String normalizedUrl = endpointUrl.trim();
        validateEndpointUrl(normalizedUrl);

        try {
            jdbcTemplate.update(
                    "INSERT INTO mcp_tool (tenant_id, name, description, endpoint_url, method) "
                            + "VALUES (0, ?, ?, ?, ?) "
                            + "ON CONFLICT (tenant_id, name) DO UPDATE SET "
                            + "description = EXCLUDED.description, "
                            + "endpoint_url = EXCLUDED.endpoint_url, "
                            + "method = EXCLUDED.method",
                    normalizedName,
                    description != null ? description.trim() : "",
                    normalizedUrl,
                    normalizedMethod);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            throw new BizException(500, "保存 MCP 工具失败: " + e.getMessage());
        }

        registry.put(normalizedName, new McpToolDefinition(
                normalizedName,
                description != null ? description.trim() : "",
                normalizedUrl,
                normalizedMethod
        ));
    }

    public boolean unregisterTool(String name) {
        if (!StringUtils.hasText(name)) {
            return false;
        }
        String normalizedName = name.trim();
        boolean removed = registry.remove(normalizedName) != null;
        try {
            jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = 0 AND name = ?", normalizedName);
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

    public List<McpToolDefinition> listTools() {
        return new ArrayList<>(registry.values());
    }

    public McpToolDefinition getTool(String name) {
        if (!StringUtils.hasText(name)) {
            return null;
        }
        return registry.get(name.trim());
    }

    public String invokeTool(String toolName, String argumentsJson) {
        McpToolDefinition def = getTool(toolName);
        if (def == null) {
            return "未找到名为「" + toolName + "」的已注册 MCP 工具。";
        }

        try {
            Map<String, Object> arguments = StringUtils.hasText(argumentsJson)
                    ? objectMapper.readValue(argumentsJson, new TypeReference<>() {})
                    : Map.of();

            ResponseEntity<String> response;
            if ("GET".equalsIgnoreCase(def.getMethod())) {
                UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(def.getEndpointUrl());
                for (Map.Entry<String, Object> entry : arguments.entrySet()) {
                    if (entry.getValue() != null) {
                        builder.queryParam(entry.getKey(), String.valueOf(entry.getValue()));
                    }
                }
                response = restTemplate.getForEntity(builder.build().toUri(), String.class);
            } else {
                Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("jsonrpc", "2.0");
                payload.put("id", System.currentTimeMillis());
                payload.put("method", "tools/call");
                payload.put("params", Map.of(
                        "name", def.getName(),
                        "arguments", arguments
                ));

                HttpHeaders headers = new HttpHeaders();
                headers.setContentType(MediaType.APPLICATION_JSON);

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
        } catch (Exception e) {
            log.warn("Failed to invoke MCP tool {}: {}", toolName, e.getMessage());
            return "调用 MCP 工具「" + toolName + "」失败: " + e.getMessage();
        }
    }
}
