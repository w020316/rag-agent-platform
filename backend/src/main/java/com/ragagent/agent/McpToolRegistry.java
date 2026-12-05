package com.ragagent.agent;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;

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
    private final RestTemplate restTemplate = new RestTemplate();
    private final Map<String, McpToolDefinition> registry = new ConcurrentHashMap<>();

    @Data
    @AllArgsConstructor
    public static class McpToolDefinition {
        private String name;
        private String description;
        private String endpointUrl;
    }

    public void registerTool(String name, String description, String endpointUrl) {
        if (!StringUtils.hasText(name) || !StringUtils.hasText(endpointUrl)) {
            throw new IllegalArgumentException("MCP tool name and endpointUrl must not be blank");
        }
        String normalizedName = name.trim();
        registry.put(normalizedName, new McpToolDefinition(
                normalizedName,
                description != null ? description.trim() : "",
                endpointUrl.trim()
        ));
    }

    public boolean unregisterTool(String name) {
        if (!StringUtils.hasText(name)) {
            return false;
        }
        return registry.remove(name.trim()) != null;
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

            ResponseEntity<String> response = restTemplate.postForEntity(
                    def.getEndpointUrl(),
                    new HttpEntity<>(payload, headers),
                    String.class
            );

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
