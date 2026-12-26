package com.ragagent.agent;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ragagent.common.BizException;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * MCP 工具注册中心（v2.10.0 MF-3 增强）：
 * - 保留原有 http 单端点包装（GET 查询串 / POST JSON-RPC tools/call）；
 * - 新增 streamable_http（initialize → notifications/initialized → tools/list / tools/call，兼容 JSON 与 SSE 响应、Mcp-Session-Id）；
 * - 新增 legacy sse（GET SSE 发现 message endpoint，POST JSON-RPC 后从 SSE 流读取响应，失败回退 streamable_http）；
 * - 新增受限 stdio（默认关闭，仅自托管显式开启并命中 MCP_STDIO_ALLOWED_COMMANDS 白名单，禁止 shell 拼接）；
 * - 敏感请求头（Authorization/X-API-Key/Cookie 等）列表回显掩码，编辑传回掩码时保留原值；禁止 Host 等危险头；
 * - 所有远程请求禁用自动重定向并再次过 SSRF 校验。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class McpToolRegistry {

    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbcTemplate;

    @Value("${ragagent.mcp.stdio-enabled:false}")
    private boolean stdioEnabled;

    /** 逗号分隔的可执行文件名白名单（如 npx,python,uvx），仅 stdioEnabled=true 时生效 */
    @Value("${ragagent.mcp.stdio-allowed-commands:}")
    private String stdioAllowedCommandsRaw;

    /** tenantId:name -> definition */
    private final Map<String, McpToolDefinition> registry = new ConcurrentHashMap<>();
    private final Map<Long, Boolean> loadedTenants = new ConcurrentHashMap<>();
    private final Map<Long, Object> tenantLoadLocks = new ConcurrentHashMap<>();

    private static final List<String> BUILTIN_TOOL_NAMES = List.of(
            "getCurrentTime", "getKnowledgeBaseStats", "listMcpTools", "callMcpTool");

    public static final String TRANSPORT_HTTP = "http";
    public static final String TRANSPORT_STREAMABLE = "streamable_http";
    public static final String TRANSPORT_SSE = "sse";
    public static final String TRANSPORT_STDIO = "stdio";
    private static final Set<String> TRANSPORTS = Set.of(
            TRANSPORT_HTTP, TRANSPORT_STREAMABLE, TRANSPORT_SSE, TRANSPORT_STDIO);

    private static final Set<String> SENSITIVE_HEADERS = Set.of(
            "authorization", "proxy-authorization", "x-api-key", "api-key", "cookie", "set-cookie",
            "x-auth-token", "x-access-token");
    private static final Set<String> FORBIDDEN_HEADERS = Set.of(
            "host", "content-length", "connection", "transfer-encoding", "upgrade", "expect", "te", "trailer",
            "proxy-connection", "keep-alive");

    private static final String MCP_PROTOCOL_VERSION = "2025-03-26";
    private static final AtomicInteger RPC_ID = new AtomicInteger(100);

    @Data
    @NoArgsConstructor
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
        /** 传输方式：http / streamable_http / sse / stdio */
        private String transport;
        /** 远端 MCP 工具真实名称（多工具端点时使用，为空则用本地 name） */
        private String remoteToolName;
        /** stdio 启动命令（仅 transport=stdio） */
        private String command;
        /** stdio 启动参数（仅 transport=stdio） */
        private List<String> args;

        /** 兼容旧 8 参构造（v2.9 及既有单测） */
        public McpToolDefinition(String name, String description, String endpointUrl, String method,
                                 Map<String, String> headers, Integer timeoutMs, Boolean enabled, String inputSchema) {
            this(name, description, endpointUrl, method, headers, timeoutMs, enabled, inputSchema,
                    TRANSPORT_HTTP, null, null, null);
        }

        public McpToolDefinition(String name, String description, String endpointUrl, String method,
                                 Map<String, String> headers, Integer timeoutMs, Boolean enabled, String inputSchema,
                                 String transport, String remoteToolName, String command, List<String> args) {
            this.name = name;
            this.description = description;
            this.endpointUrl = endpointUrl;
            this.method = method;
            this.headers = headers;
            this.timeoutMs = timeoutMs;
            this.enabled = enabled;
            this.inputSchema = inputSchema;
            this.transport = StringUtils.hasText(transport) ? transport : TRANSPORT_HTTP;
            this.remoteToolName = remoteToolName;
            this.command = command;
            this.args = args;
        }
    }

    private static String key(Long tenantId, String name) {
        return tenantId + ":" + (name == null ? "" : name.trim().toLowerCase());
    }

    // ==================== 加载与持久化 ====================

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
                        "SELECT tenant_id, name, description, endpoint_url, method, headers, timeout_ms, enabled, "
                                + "input_schema, transport, remote_tool_name, command_config "
                                + "FROM mcp_tool WHERE tenant_id = ?", tenantId);
                if (rows != null) {
                    for (Map<String, Object> row : rows) {
                        String transport = row.get("transport") != null ? String.valueOf(row.get("transport")) : TRANSPORT_HTTP;
                        String command = null;
                        List<String> args = null;
                        Object cfgRaw = row.get("command_config");
                        if (cfgRaw != null && StringUtils.hasText(String.valueOf(cfgRaw))) {
                            try {
                                JsonNode cfg = objectMapper.readTree(String.valueOf(cfgRaw));
                                if (cfg.hasNonNull("command")) command = cfg.get("command").asText();
                                if (cfg.has("args") && cfg.get("args").isArray()) {
                                    args = new ArrayList<>();
                                    for (JsonNode a : cfg.get("args")) args.add(a.asText());
                                }
                            } catch (Exception ignored) {
                                // 兼容历史/损坏配置，不阻塞加载
                            }
                        }
                        McpToolDefinition def = new McpToolDefinition(
                                (String) row.get("name"),
                                row.get("description") != null ? (String) row.get("description") : "",
                                (String) row.get("endpoint_url"),
                                (String) row.get("method"),
                                parseHeadersJson((String) row.get("headers")),
                                row.get("timeout_ms") != null ? ((Number) row.get("timeout_ms")).intValue() : 10000,
                                row.get("enabled") == null || Boolean.TRUE.equals(row.get("enabled")),
                                (String) row.get("input_schema"),
                                transport,
                                row.get("remote_tool_name") != null ? String.valueOf(row.get("remote_tool_name")) : null,
                                command,
                                args);
                        registry.putIfAbsent(key(tenantId, def.getName()), def);
                    }
                }
                loadedTenants.put(tenantId, true);
            } catch (Exception e) {
                log.warn("Load persisted MCP tools for tenant {} failed (will retry next time): {}", tenantId, e.getMessage());
            }
        }
    }

    /** 兼容旧调用：8 参注册，默认 http 单端点包装 */
    public void registerTool(Long tenantId, String name, String description, String endpointUrl,
                             String method, Map<String, String> headers, Integer timeoutMs, String inputSchema) {
        registerTool(tenantId, name, description, endpointUrl, method, headers, timeoutMs, inputSchema,
                TRANSPORT_HTTP, null, null, null);
    }

    public McpToolDefinition registerTool(Long tenantId, String name, String description, String endpointUrl,
                                          String method, Map<String, String> headers, Integer timeoutMs, String inputSchema,
                                          String transport, String remoteToolName, String command, List<String> args) {
        if (!StringUtils.hasText(name)) {
            throw new BizException(400, "工具名称不能为空");
        }
        String normalizedName = name.trim();
        validateToolName(normalizedName);
        ensureTenantLoaded(tenantId);

        String normalizedTransport = normalizeTransport(transport, TRANSPORT_HTTP);
        String normalizedUrl = endpointUrl != null ? endpointUrl.trim() : "";
        String normalizedCommand = StringUtils.hasText(command) ? command.trim() : null;
        List<String> normalizedArgs = normalizeArgs(args);
        if (TRANSPORT_STDIO.equals(normalizedTransport)) {
            if (!StringUtils.hasText(normalizedCommand)) {
                throw new BizException(400, "stdio 传输方式需要填写启动命令 command");
            }
            validateStdioAllowed(normalizedCommand, normalizedArgs);
            if (!StringUtils.hasText(normalizedUrl)) {
                normalizedUrl = normalizedCommand;
            }
            if (normalizedUrl.length() > 512) normalizedUrl = normalizedUrl.substring(0, 512);
        } else {
            if (!StringUtils.hasText(normalizedUrl)) {
                throw new BizException(400, "工具端点 URL 不能为空");
            }
            validateEndpointUrl(normalizedUrl);
            normalizedCommand = null;
            normalizedArgs = null;
        }

        String normalizedMethod = StringUtils.hasText(method) ? method.trim().toUpperCase(Locale.ROOT) : "POST";
        if (!"GET".equals(normalizedMethod) && !"POST".equals(normalizedMethod)) {
            throw new BizException(400, "MCP 工具仅支持 GET / POST 方法");
        }
        if (timeoutMs != null && (timeoutMs < 1000 || timeoutMs > 60_000)) {
            throw new BizException(400, "调用超时需在 1000 到 60000 毫秒之间，当前值：" + timeoutMs);
        }
        int normalizedTimeout = timeoutMs != null ? timeoutMs : 10_000;

        String normalizedSchema = normalizeInputSchema(inputSchema);
        McpToolDefinition previous = registry.get(key(tenantId, normalizedName));
        Map<String, String> sanitizedHeaders = sanitizeHeaders(headers, previous != null ? previous.getHeaders() : null);

        String remoteName = StringUtils.hasText(remoteToolName) ? remoteToolName.trim() : null;
        if (remoteName != null && remoteName.length() > 128) {
            throw new BizException(400, "远端工具名称不能超过 128 个字符");
        }

        String headersJson = serializeHeaders(sanitizedHeaders);
        String commandConfigJson = serializeCommandConfig(normalizedCommand, normalizedArgs);
        String descriptionText = description != null ? description.trim() : "";

        try {
            jdbcTemplate.update(
                    "INSERT INTO mcp_tool (tenant_id, name, description, endpoint_url, method, headers, timeout_ms, input_schema, "
                            + "transport, remote_tool_name, command_config) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                            + "ON CONFLICT (tenant_id, name) DO UPDATE SET "
                            + "description = EXCLUDED.description, "
                            + "endpoint_url = EXCLUDED.endpoint_url, "
                            + "method = EXCLUDED.method, "
                            + "headers = EXCLUDED.headers, "
                            + "timeout_ms = EXCLUDED.timeout_ms, "
                            + "input_schema = EXCLUDED.input_schema, "
                            + "transport = EXCLUDED.transport, "
                            + "remote_tool_name = EXCLUDED.remote_tool_name, "
                            + "command_config = EXCLUDED.command_config",
                    tenantId, normalizedName, descriptionText, normalizedUrl, normalizedMethod,
                    headersJson, normalizedTimeout, normalizedSchema,
                    normalizedTransport, remoteName, commandConfigJson);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Failed to save MCP tool {} for tenant {}: {}", normalizedName, tenantId, e.getMessage());
            throw new BizException(500, "保存 MCP 工具失败，请稍后重试");
        }

        boolean enabled = previous == null || !Boolean.FALSE.equals(previous.getEnabled());
        McpToolDefinition saved = new McpToolDefinition(
                normalizedName, descriptionText, normalizedUrl, normalizedMethod, sanitizedHeaders,
                normalizedTimeout, enabled, normalizedSchema, normalizedTransport, remoteName,
                normalizedCommand, normalizedArgs);
        registry.put(key(tenantId, normalizedName), saved);
        return saved;
    }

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

    // ==================== 列表 / 回显脱敏 ====================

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

    /** 列表对外视图：敏感请求头掩码，绝不回显明文 token */
    public List<McpToolDefinition> listToolsPublic(Long tenantId) {
        List<McpToolDefinition> views = new ArrayList<>();
        for (McpToolDefinition def : listTools(tenantId)) {
            views.add(toPublicView(def));
        }
        return views;
    }

    public McpToolDefinition toPublicView(McpToolDefinition def) {
        if (def == null) return null;
        McpToolDefinition copy = new McpToolDefinition(
                def.getName(), def.getDescription(), def.getEndpointUrl(), def.getMethod(),
                maskHeaders(def.getHeaders()), def.getTimeoutMs(), def.getEnabled(), def.getInputSchema(),
                def.getTransport(), def.getRemoteToolName(), def.getCommand(),
                def.getArgs() != null ? new ArrayList<>(def.getArgs()) : null);
        return copy;
    }

    private Map<String, String> maskHeaders(Map<String, String> headers) {
        if (headers == null || headers.isEmpty()) return headers;
        Map<String, String> masked = new LinkedHashMap<>();
        for (Map.Entry<String, String> e : headers.entrySet()) {
            String k = e.getKey();
            String v = e.getValue();
            if (k != null && SENSITIVE_HEADERS.contains(k.trim().toLowerCase(Locale.ROOT)) && v != null) {
                String trimmed = v.trim();
                masked.put(k, trimmed.length() > 4 ? "***" + trimmed.substring(trimmed.length() - 4) : "***");
            } else {
                masked.put(k, v);
            }
        }
        return masked;
    }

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

    // ==================== 校验与规范化 ====================

    private String normalizeTransport(String transport, String defaultTransport) {
        if (!StringUtils.hasText(transport)) return defaultTransport;
        String t = transport.trim().toLowerCase(Locale.ROOT);
        if (!TRANSPORTS.contains(t)) {
            throw new BizException(400, "不支持的传输方式：" + transport + "（可选 http / streamable_http / sse / stdio）");
        }
        return t;
    }

    private List<String> normalizeArgs(List<String> args) {
        if (args == null || args.isEmpty()) return null;
        if (args.size() > 50) {
            throw new BizException(400, "stdio 启动参数不能超过 50 个");
        }
        List<String> out = new ArrayList<>();
        for (String a : args) {
            if (a == null) continue;
            if (a.length() > 500 || a.indexOf('\n') >= 0 || a.indexOf('\r') >= 0 || a.indexOf('\0') >= 0) {
                throw new BizException(400, "stdio 启动参数不合法（长度需 ≤500 且不能包含换行）");
            }
            out.add(a);
        }
        return out.isEmpty() ? null : out;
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

    private String normalizeInputSchema(String inputSchema) {
        if (!StringUtils.hasText(inputSchema)) return null;
        try {
            JsonNode node = objectMapper.readTree(inputSchema);
            if (node == null || !node.isObject()) {
                throw new BizException(400, "参数 Schema 必须是 JSON 对象（JSON Schema 格式）");
            }
            if (node.has("type") && !"object".equals(node.get("type").asText())) {
                throw new BizException(400, "参数 Schema 的 type 必须为 object");
            }
            return objectMapper.writeValueAsString(node);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            throw new BizException(400, "参数 Schema 不是合法的 JSON，请检查格式");
        }
    }

    private void validateEndpointUrl(String endpointUrl) {
        URI uri;
        try {
            uri = new URI(endpointUrl);
        } catch (URISyntaxException e) {
            throw new BizException(400, "工具端点 URL 格式不正确");
        }
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw new BizException(400, "工具端点 URL 仅支持 http/https 协议");
        }
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        if (host.isEmpty()
                || "localhost".equals(host) || host.endsWith(".localhost")
                || "127.0.0.1".equals(host) || "0.0.0.0".equals(host)
                || "::1".equals(host) || "[::1]".equals(host)
                || host.startsWith("169.254.")
                || host.startsWith("10.")
                || host.startsWith("192.168.")
                || isRfc1918172(host)
                || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
            throw new BizException(400, "工具端点不允许指向本机、内网或云元数据地址");
        }
    }

    private boolean isRfc1918172(String host) {
        if (!host.startsWith("172.")) return false;
        String[] parts = host.split("\\.");
        if (parts.length < 2) return false;
        try {
            int second = Integer.parseInt(parts[1]);
            return second >= 16 && second <= 31;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private Map<String, String> sanitizeHeaders(Map<String, String> incoming, Map<String, String> existing) {
        if (incoming == null || incoming.isEmpty()) return null;
        Map<String, String> out = new LinkedHashMap<>();
        for (Map.Entry<String, String> e : incoming.entrySet()) {
            String k = e.getKey() != null ? e.getKey().trim() : "";
            if (k.isEmpty()) continue;
            if (k.length() > 128 || k.contains("\n") || k.contains("\r") || k.contains(":")) {
                throw new BizException(400, "请求头名称不合法：" + k);
            }
            String lower = k.toLowerCase(Locale.ROOT);
            if (FORBIDDEN_HEADERS.contains(lower)) {
                throw new BizException(400, "不允许自定义请求头 " + k + "（Host/Content-Length/Connection 等由系统管理）");
            }
            String v = e.getValue() != null ? e.getValue().trim() : "";
            if (v.contains("\n") || v.contains("\r") || v.length() > 4096) {
                throw new BizException(400, "请求头 " + k + " 的值不合法");
            }
            if (SENSITIVE_HEADERS.contains(lower) && isMaskedValue(v)) {
                String original = existing != null ? getHeaderIgnoreCase(existing, k) : null;
                if (!StringUtils.hasText(original)) {
                    throw new BizException(400, "敏感请求头 " + k + " 不能使用掩码值，请重新填写完整值");
                }
                out.put(k, original);
                continue;
            }
            out.put(k, v);
        }
        return out.isEmpty() ? null : out;
    }

    private boolean isMaskedValue(String v) {
        return v != null && (v.contains("***") || v.contains("•••") || v.equalsIgnoreCase("masked"));
    }

    private String getHeaderIgnoreCase(Map<String, String> headers, String key) {
        if (headers == null) return null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(key)) return e.getValue();
        }
        return null;
    }

    private String serializeHeaders(Map<String, String> headers) {
        if (headers == null || headers.isEmpty()) return null;
        try {
            return objectMapper.writeValueAsString(headers);
        } catch (Exception e) {
            return null;
        }
    }

    private String serializeCommandConfig(String command, List<String> args) {
        if (!StringUtils.hasText(command) && (args == null || args.isEmpty())) return null;
        Map<String, Object> cfg = new LinkedHashMap<>();
        cfg.put("command", command);
        cfg.put("args", args != null ? args : List.of());
        try {
            return objectMapper.writeValueAsString(cfg);
        } catch (Exception e) {
            return null;
        }
    }

    private Map<String, String> parseHeadersJson(String json) {
        if (!StringUtils.hasText(json)) return null;
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return null;
        }
    }

    // ==================== stdio 白名单 ====================

    private void validateStdioAllowed(String command, List<String> args) {
        if (!stdioEnabled) {
            throw new BizException(403, "stdio 传输未启用：出于安全考虑默认关闭，仅自托管部署可设置 RAGAGENT_MCP_STDIO_ENABLED=true 并配置命令白名单");
        }
        Set<String> allowed = new LinkedHashSet<>();
        if (stdioAllowedCommandsRaw != null) {
            for (String s : stdioAllowedCommandsRaw.split(",")) {
                if (StringUtils.hasText(s)) allowed.add(s.trim().toLowerCase(Locale.ROOT));
            }
        }
        String cmd = command != null ? command.trim() : "";
        if (cmd.isEmpty() || cmd.contains("/") || cmd.contains("\\") || cmd.contains("..") || cmd.indexOf('\0') >= 0) {
            throw new BizException(400, "stdio 启动命令必须是不含路径分隔符的可执行文件名，且需命中服务端白名单");
        }
        String base = cmd.toLowerCase(Locale.ROOT);
        if (base.endsWith(".exe")) base = base.substring(0, base.length() - 4);
        if (!allowed.contains(base)) {
            throw new BizException(403, "stdio 启动命令「" + cmd + "」不在服务端白名单内（MCP_STDIO_ALLOWED_COMMANDS）");
        }
        if (args != null && args.size() > 50) {
            throw new BizException(400, "stdio 启动参数不能超过 50 个");
        }
    }

    // ==================== 远端发现 / 导入 ====================

    public Map<String, Object> discoverTools(String endpointUrl, String transport, Map<String, String> headers, Integer timeoutMs) {
        if (!StringUtils.hasText(endpointUrl)) {
            throw new BizException(400, "请填写 MCP 端点 URL");
        }
        String url = endpointUrl.trim();
        String t = normalizeTransport(transport, TRANSPORT_STREAMABLE);
        if (TRANSPORT_STDIO.equals(t)) {
            throw new BizException(400, "stdio 为本地进程模式，不支持通过 HTTP tools/list 自动发现");
        }
        validateEndpointUrl(url);
        int timeout = normalizeTimeout(timeoutMs, 15_000);
        Map<String, String> cleanHeaders = sanitizeHeaders(headers, null);
        if (TRANSPORT_HTTP.equals(t)) t = TRANSPORT_STREAMABLE; // 自动发现统一走 MCP 协议

        List<Map<String, Object>> tools = new ArrayList<>();
        JsonNode serverInfo = null;
        String cursor = null;
        String sessionId = null;
        SseLegacySession sseSession = null;
        try {
            if (TRANSPORT_SSE.equals(t)) {
                try {
                    sseSession = openLegacySse(url, cleanHeaders, timeout);
                    RpcResult init = sseSession.call("initialize", initializeParams(), true, timeout);
                    JsonNode initResult = unwrapResult(init);
                    if (initResult != null && initResult.has("serverInfo")) serverInfo = initResult.get("serverInfo");
                    sseSession.notify("notifications/initialized", null, timeout);
                } catch (Exception sseErr) {
                    log.warn("Legacy SSE initialize failed, fallback to streamable_http: {}", sseErr.getMessage());
                    closeQuietly(sseSession);
                    sseSession = null;
                    t = TRANSPORT_STREAMABLE;
                }
            }
            if (!TRANSPORT_SSE.equals(t)) {
                StreamableSession session = streamableInitialize(url, cleanHeaders, timeout);
                sessionId = session.sessionId;
                if (session.initResult != null && session.initResult.has("serverInfo")) {
                    serverInfo = session.initResult.get("serverInfo");
                }
                for (int page = 0; page < 10; page++) {
                    Map<String, Object> params = new LinkedHashMap<>();
                    if (StringUtils.hasText(cursor)) params.put("cursor", cursor);
                    RpcResult res = streamableRequest(url, cleanHeaders, timeout, sessionId, "tools/list", params, true);
                    JsonNode result = unwrapResult(res);
                    if (result == null) break;
                    collectDiscoveredTools(result, tools);
                    cursor = result.hasNonNull("nextCursor") ? result.get("nextCursor").asText() : null;
                    if (!StringUtils.hasText(cursor)) break;
                }
            } else {
                for (int page = 0; page < 10; page++) {
                    Map<String, Object> params = new LinkedHashMap<>();
                    if (StringUtils.hasText(cursor)) params.put("cursor", cursor);
                    RpcResult res = sseSession.call("tools/list", params, true, timeout);
                    JsonNode result = unwrapResult(res);
                    if (result == null) break;
                    collectDiscoveredTools(result, tools);
                    cursor = result.hasNonNull("nextCursor") ? result.get("nextCursor").asText() : null;
                    if (!StringUtils.hasText(cursor)) break;
                }
            }
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            log.warn("MCP discover failed for {}: {}", url, e.getMessage());
            throw new BizException(400, localizeRemoteError("发现远端工具失败", e));
        } finally {
            closeQuietly(sseSession);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("tools", tools);
        if (serverInfo != null) out.put("serverInfo", serverInfo);
        return out;
    }

    public Map<String, Object> importTools(Long tenantId, String endpointUrl, String transport,
                                           Map<String, String> headers, Integer timeoutMs,
                                           List<Map<String, Object>> tools, boolean overwrite) {
        if (tools == null || tools.isEmpty()) {
            throw new BizException(400, "请选择至少一个要导入的远端工具");
        }
        if (tools.size() > 50) {
            throw new BizException(400, "单次最多导入 50 个工具");
        }
        String t = normalizeTransport(transport, TRANSPORT_STREAMABLE);
        if (TRANSPORT_HTTP.equals(t)) t = TRANSPORT_STREAMABLE; // 通过 tools/list 导入的工具使用标准 MCP 会话调用
        List<McpToolDefinition> imported = new ArrayList<>();
        for (Map<String, Object> item : tools) {
            String remoteName = item.get("name") != null ? String.valueOf(item.get("name")).trim() : "";
            if (!StringUtils.hasText(remoteName)) continue;
            String localName = sanitizeLocalName(remoteName);
            McpToolDefinition existing = getTool(tenantId, localName);
            if (existing != null && !overwrite) {
                int suffix = 2;
                while (getTool(tenantId, localName + "_" + suffix) != null && suffix < 100) suffix++;
                localName = localName + "_" + suffix;
            }
            if (isBuiltinName(localName)) {
                localName = localName + "_mcp";
            }
            if (localName.length() > 64) {
                localName = localName.substring(0, 58) + "_" + Math.abs(remoteName.hashCode() % 1000);
            }
            String desc = item.get("description") != null ? String.valueOf(item.get("description")) : "";
            String schema = null;
            Object rawSchema = item.get("inputSchema");
            if (rawSchema instanceof Map || rawSchema instanceof List) {
                try {
                    schema = objectMapper.writeValueAsString(rawSchema);
                } catch (Exception ignored) {
                }
            } else if (rawSchema instanceof String && StringUtils.hasText((String) rawSchema)) {
                schema = ((String) rawSchema).trim();
            }
            McpToolDefinition saved = registerTool(tenantId, localName, desc, endpointUrl, "POST",
                    headers, timeoutMs, schema, t, remoteName, null, null);
            imported.add(saved);
        }
        if (imported.isEmpty()) {
            throw new BizException(400, "所选工具均缺少有效名称，未导入任何工具");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("imported", imported.size());
        List<McpToolDefinition> publicTools = new ArrayList<>();
        for (McpToolDefinition d : imported) publicTools.add(toPublicView(d));
        out.put("tools", publicTools);
        return out;
    }

    private String sanitizeLocalName(String remoteName) {
        String s = remoteName.trim().replaceAll("[^A-Za-z0-9_\\-\\u4e00-\\u9fa5]", "_");
        if (s.isEmpty()) s = "mcp_tool";
        if (s.length() > 64) s = s.substring(0, 64);
        return s;
    }

    private boolean isBuiltinName(String name) {
        for (String b : BUILTIN_TOOL_NAMES) {
            if (b.equalsIgnoreCase(name)) return true;
        }
        return false;
    }

    private void collectDiscoveredTools(JsonNode result, List<Map<String, Object>> tools) {
        JsonNode arr = result.has("tools") ? result.get("tools") : null;
        if (arr == null || !arr.isArray()) return;
        for (JsonNode t : arr) {
            if (t == null || !t.hasNonNull("name")) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("name", t.get("name").asText());
            if (t.hasNonNull("description")) item.put("description", t.get("description").asText());
            if (t.has("inputSchema") && !t.get("inputSchema").isNull()) {
                JsonNode schema = t.get("inputSchema");
                if (schema.isTextual()) {
                    String txt = schema.asText();
                    try {
                        item.put("inputSchema", objectMapper.readTree(txt));
                    } catch (Exception e) {
                        item.put("inputSchema", txt);
                    }
                } else {
                    item.put("inputSchema", schema);
                }
            }
            tools.add(item);
        }
    }

    // ==================== 试运行 / Agent 调用 ====================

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
                    : new LinkedHashMap<>();
            String validationError = validateArgumentsAgainstSchema(def, arguments);
            if (validationError != null) {
                return "调用工具「" + toolName + "」失败：" + validationError;
            }
            String transport = normalizeTransport(def.getTransport(), TRANSPORT_HTTP);
            int timeout = def.getTimeoutMs() != null ? def.getTimeoutMs() : 10_000;
            String remoteName = StringUtils.hasText(def.getRemoteToolName()) ? def.getRemoteToolName() : def.getName();

            if (TRANSPORT_STDIO.equals(transport)) {
                return invokeStdio(def, arguments, timeout);
            }
            if (TRANSPORT_STREAMABLE.equals(transport)) {
                RpcResult res = streamableCall(def.getEndpointUrl(), def.getHeaders(), timeout, "tools/call",
                        toolsCallParams(remoteName, arguments));
                return formatToolCallResult(toolName, res);
            }
            if (TRANSPORT_SSE.equals(transport)) {
                try {
                    return invokeLegacySse(def, remoteName, arguments, timeout);
                } catch (Exception sseErr) {
                    log.warn("Legacy SSE call failed for {}, fallback to streamable_http: {}", toolName, sseErr.getMessage());
                    RpcResult res = streamableCall(def.getEndpointUrl(), def.getHeaders(), timeout, "tools/call",
                            toolsCallParams(remoteName, arguments));
                    return formatToolCallResult(toolName, res);
                }
            }
            return invokeHttpWrapper(def, remoteName, arguments, timeout);
        } catch (BizException e) {
            return "调用工具「" + toolName + "」失败：" + e.getMessage();
        } catch (UpstreamHttpException e) {
            log.warn("Failed to invoke MCP tool {}: HTTP {} body={}", toolName, e.status, abbreviate(e.body, 300));
            return localizeInvokeError(toolName, e, e.status, e.body);
        } catch (Exception e) {
            log.warn("Failed to invoke MCP tool {}: {}", toolName, e.getMessage());
            return localizeInvokeError(toolName, e, null, null);
        }
    }

    /** http 单端点包装：GET 查询串 / POST JSON-RPC tools/call（保持 v2.9 兼容行为） */
    private String invokeHttpWrapper(McpToolDefinition def, String remoteName, Map<String, Object> arguments, int timeout)
            throws Exception {
        HttpClient client = newHttpClient(timeout);
        Map<String, String> headers = new LinkedHashMap<>();
        if (def.getHeaders() != null) headers.putAll(def.getHeaders());
        HttpResponse<String> response;
        if ("GET".equalsIgnoreCase(def.getMethod())) {
            validateEndpointUrl(def.getEndpointUrl());
            StringBuilder url = new StringBuilder(def.getEndpointUrl());
            boolean first = !def.getEndpointUrl().contains("?");
            for (Map.Entry<String, Object> entry : arguments.entrySet()) {
                if (entry.getValue() == null) continue;
                url.append(first ? "?" : "&").append(urlEncode(entry.getKey())).append("=")
                        .append(urlEncode(String.valueOf(entry.getValue())));
                first = false;
            }
            HttpRequest.Builder rb = HttpRequest.newBuilder(URI.create(url.toString()))
                    .timeout(Duration.ofMillis(timeout)).GET();
            applyHeaders(rb, headers);
            response = client.send(rb.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } else {
            validateEndpointUrl(def.getEndpointUrl());
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("jsonrpc", "2.0");
            payload.put("id", RPC_ID.incrementAndGet());
            payload.put("method", "tools/call");
            payload.put("params", toolsCallParams(remoteName, arguments));
            HttpRequest.Builder rb = HttpRequest.newBuilder(URI.create(def.getEndpointUrl()))
                    .timeout(Duration.ofMillis(timeout))
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json, text/event-stream")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload), StandardCharsets.UTF_8));
            applyHeaders(rb, headers);
            response = client.send(rb.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        }
        if (response.statusCode() >= 300) {
            throw new UpstreamHttpException(response.statusCode(), response.body());
        }
        String body = response.body();
        if (!StringUtils.hasText(body)) return "";
        JsonNode root = parseRpcBody(body, response.headers().firstValue("Content-Type").orElse(""));
        if (root == null) return body;
        return formatRpcResult(root);
    }

    private String invokeLegacySse(McpToolDefinition def, String remoteName, Map<String, Object> arguments, int timeout)
            throws Exception {
        SseLegacySession session = openLegacySse(def.getEndpointUrl(), def.getHeaders(), timeout);
        try {
            RpcResult init = session.call("initialize", initializeParams(), true, timeout);
            session.notify("notifications/initialized", null, timeout);
            RpcResult res = session.call("tools/call", toolsCallParams(remoteName, arguments), true, timeout);
            return formatToolCallResult(def.getName(), res);
        } finally {
            closeQuietly(session);
        }
    }

    private RpcResult streamableCall(String url, Map<String, String> headers, int timeout, String method,
                                     Map<String, Object> params) throws Exception {
        StreamableSession session = streamableInitialize(url, headers, timeout);
        return streamableRequest(url, headers, timeout, session.sessionId, method, params, true);
    }

    private StreamableSession streamableInitialize(String url, Map<String, String> headers, int timeout) throws Exception {
        try {
            RpcResult init = streamableRequest(url, headers, timeout, null, "initialize", initializeParams(), true);
            StreamableSession session = new StreamableSession();
            session.sessionId = init.sessionId;
            session.initResult = unwrapResult(init);
            try {
                streamableRequest(url, headers, timeout, session.sessionId, "notifications/initialized", null, false);
            } catch (Exception e) {
                log.debug("MCP notifications/initialized failed (non-fatal): {}", e.getMessage());
            }
            return session;
        } catch (UpstreamHttpException e) {
            if (e.status == 401 || e.status == 403 || e.status == 429) throw e;
            // 兼容不要求 initialize 的简化 MCP 端点：直接 tools/call/list
            StreamableSession session = new StreamableSession();
            session.initialized = false;
            return session;
        }
    }

    private RpcResult streamableRequest(String url, Map<String, String> headers, int timeout, String sessionId,
                                        String method, Map<String, Object> params, boolean expectResponse) throws Exception {
        validateEndpointUrl(url);
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("jsonrpc", "2.0");
        int id = RPC_ID.incrementAndGet();
        boolean isNotification = method.startsWith("notifications/");
        if (!isNotification) msg.put("id", id);
        msg.put("method", method);
        if (params != null) msg.put("params", params);
        else if (!isNotification) msg.put("params", new LinkedHashMap<>());

        HttpClient client = newHttpClient(timeout);
        HttpRequest.Builder rb = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMillis(timeout))
                .header("Content-Type", "application/json")
                .header("Accept", "application/json, text/event-stream")
                .header("MCP-Protocol-Version", MCP_PROTOCOL_VERSION)
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(msg), StandardCharsets.UTF_8));
        applyHeaders(rb, headers);
        if (StringUtils.hasText(sessionId)) rb.header("Mcp-Session-Id", sessionId);
        HttpResponse<String> response = client.send(rb.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() >= 300) {
            throw new UpstreamHttpException(response.statusCode(), response.body());
        }
        RpcResult result = new RpcResult();
        result.sessionId = response.headers().firstValue("Mcp-Session-Id").orElse(sessionId);
        if (!expectResponse || isNotification) return result;
        String contentType = response.headers().firstValue("Content-Type").orElse("");
        String body = response.body();
        if (!StringUtils.hasText(body)) {
            result.root = null;
            return result;
        }
        JsonNode root = parseRpcBody(body, contentType, id);
        result.root = root;
        if (root != null && root.has("error") && !root.get("error").isNull()) {
            throw new BizException(400, "MCP 服务返回错误：" + abbreviate(root.get("error").toString(), 300));
        }
        return result;
    }

    private RpcResult sseCall(String messageUrl, Map<String, String> headers, int timeout, String method,
                              Map<String, Object> params, boolean expectResponse, SseLegacySession session) throws Exception {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("jsonrpc", "2.0");
        boolean isNotification = method.startsWith("notifications/");
        int id = RPC_ID.incrementAndGet();
        if (!isNotification) msg.put("id", id);
        msg.put("method", method);
        if (params != null) msg.put("params", params);
        else if (!isNotification) msg.put("params", new LinkedHashMap<>());

        HttpClient client = newHttpClient(timeout);
        HttpRequest.Builder rb = HttpRequest.newBuilder(URI.create(messageUrl))
                .timeout(Duration.ofMillis(timeout))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(msg), StandardCharsets.UTF_8));
        applyHeaders(rb, headers);
        HttpResponse<String> resp = client.send(rb.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (resp.statusCode() >= 300) throw new UpstreamHttpException(resp.statusCode(), resp.body());
        if (!expectResponse || isNotification) return new RpcResult();
        // 部分服务端直接在 POST 响应返回 JSON
        String ct = resp.headers().firstValue("Content-Type").orElse("");
        if (resp.body() != null && !resp.body().isBlank()
                && (ct.contains("json") || resp.body().trim().startsWith("{"))) {
            try {
                JsonNode direct = parseRpcBody(resp.body(), ct, id);
                if (direct != null && (direct.has("result") || direct.has("error"))) {
                    RpcResult rr = new RpcResult();
                    rr.root = direct;
                    return rr;
                }
            } catch (Exception ignored) {
            }
        }
        JsonNode fromStream = session.awaitResponse(id, timeout);
        if (fromStream == null) {
            throw new BizException(400, "等待 SSE 响应超时，远端服务未返回 JSON-RPC 结果");
        }
        RpcResult rr = new RpcResult();
        rr.root = fromStream;
        if (fromStream.has("error") && !fromStream.get("error").isNull()) {
            throw new BizException(400, "MCP 服务返回错误：" + abbreviate(fromStream.get("error").toString(), 300));
        }
        return rr;
    }

    // ==================== legacy SSE 会话 ====================

    private SseLegacySession openLegacySse(String url, Map<String, String> headers, int timeout) throws Exception {
        validateEndpointUrl(url);
        HttpClient client = newHttpClient(timeout);
        HttpRequest.Builder rb = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMillis(timeout))
                .header("Accept", "text/event-stream")
                .GET();
        applyHeaders(rb, headers);
        HttpResponse<InputStream> resp = client.send(rb.build(), HttpResponse.BodyHandlers.ofInputStream());
        if (resp.statusCode() >= 300) {
            closeQuietly(resp.body());
            throw new UpstreamHttpException(resp.statusCode(), "");
        }
        SseLegacySession session = new SseLegacySession(resp.body(), headers);
        session.startReader();
        String endpoint = session.awaitEndpoint(Math.min(timeout, 8000));
        if (!StringUtils.hasText(endpoint)) {
            session.close();
            throw new BizException(400, "SSE 端点未返回 message endpoint 事件");
        }
        URI base = URI.create(url);
        URI resolved = base.resolve(endpoint.trim());
        String messageUrl = resolved.toString();
        validateEndpointUrl(messageUrl);
        session.messageUrl = messageUrl;
        return session;
    }

    private class SseLegacySession {
        final InputStream stream;
        final Map<String, String> headers;
        final BlockingQueue<SseEvent> events = new LinkedBlockingQueue<>();
        volatile String messageUrl;
        volatile boolean closed;
        Thread reader;

        SseLegacySession(InputStream stream, Map<String, String> headers) {
            this.stream = stream;
            this.headers = headers;
        }

        void startReader() {
            reader = new Thread(() -> {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String event = "message";
                    StringBuilder data = new StringBuilder();
                    String line;
                    while (!closed && (line = br.readLine()) != null) {
                        if (line.isEmpty()) {
                            if (data.length() > 0) events.offer(new SseEvent(event, data.toString()));
                            event = "message";
                            data.setLength(0);
                        } else if (line.startsWith("event:")) {
                            event = line.substring(6).trim();
                        } else if (line.startsWith("data:")) {
                            if (data.length() > 0) data.append('\n');
                            data.append(line.substring(5).trim());
                        }
                    }
                } catch (Exception ignored) {
                }
            }, "mcp-sse-reader");
            reader.setDaemon(true);
            reader.start();
        }

        String awaitEndpoint(long timeoutMs) throws InterruptedException {
            long deadline = System.currentTimeMillis() + timeoutMs;
            while (System.currentTimeMillis() < deadline) {
                SseEvent ev = events.poll(100, TimeUnit.MILLISECONDS);
                if (ev == null) continue;
                if ("endpoint".equalsIgnoreCase(ev.event) || (ev.data != null && ev.data.startsWith("/") && !ev.data.startsWith("{"))) {
                    return ev.data;
                }
                // 将非 endpoint 事件放回，供后续 JSON-RPC 响应读取
                if (ev.data != null && ev.data.trim().startsWith("{")) events.offer(ev);
            }
            return null;
        }

        RpcResult call(String method, Map<String, Object> params, boolean expectResponse, int timeout) throws Exception {
            return sseCall(messageUrl, headers, timeout, method, params, expectResponse, this);
        }

        void notify(String method, Map<String, Object> params, int timeout) throws Exception {
            sseCall(messageUrl, headers, timeout, method, params, false, this);
        }

        JsonNode awaitResponse(int id, int timeoutMs) throws InterruptedException {
            long deadline = System.currentTimeMillis() + timeoutMs;
            List<SseEvent> skipped = new ArrayList<>();
            try {
                while (System.currentTimeMillis() < deadline) {
                    SseEvent ev = events.poll(100, TimeUnit.MILLISECONDS);
                    if (ev == null) continue;
                    if (ev.data == null) continue;
                    String trimmed = ev.data.trim();
                    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) continue;
                    try {
                        JsonNode node = objectMapper.readTree(trimmed);
                        if (node.isArray()) {
                            for (JsonNode item : node) {
                                if (item.has("id") && item.get("id").asInt() == id) return item;
                            }
                        } else if (node.has("id") && node.get("id").asInt() == id) {
                            return node;
                        }
                    } catch (Exception ignored) {
                    }
                }
            } finally {
                for (SseEvent e : skipped) events.offer(e);
            }
            return null;
        }

        void close() {
            closed = true;
            closeQuietly(stream);
        }
    }

    // ==================== stdio（受限本地进程） ====================

    private String invokeStdio(McpToolDefinition def, Map<String, Object> arguments, int timeout) throws Exception {
        validateStdioAllowed(def.getCommand(), def.getArgs());
        List<String> cmd = new ArrayList<>();
        cmd.add(def.getCommand());
        if (def.getArgs() != null) cmd.addAll(def.getArgs());
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.redirectErrorStream(false);
        Process proc = pb.start();
        ExecutorService pool = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "mcp-stdio-reader");
            t.setDaemon(true);
            return t;
        });
        try {
            OutputStream out = proc.getOutputStream();
            BufferedReader reader = new BufferedReader(new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8));
            sendStdio(out, "initialize", initializeParams(), true);
            JsonNode initResp = readStdioResponse(reader, pool, timeout);
            sendStdio(out, "notifications/initialized", null, false);
            sendStdio(out, "tools/call", toolsCallParams(
                    StringUtils.hasText(def.getRemoteToolName()) ? def.getRemoteToolName() : def.getName(), arguments), true);
            JsonNode callResp = readStdioResponse(reader, pool, timeout);
            if (callResp == null) {
                throw new BizException(400, "stdio MCP 进程未返回响应（超时或进程提前退出）");
            }
            if (callResp.has("error") && !callResp.get("error").isNull()) {
                throw new BizException(400, "MCP 服务返回错误：" + abbreviate(callResp.get("error").toString(), 300));
            }
            return formatRpcResult(callResp);
        } finally {
            try {
                proc.destroy();
                if (!proc.waitFor(1, TimeUnit.SECONDS)) proc.destroyForcibly();
            } catch (Exception ignored) {
            }
            pool.shutdownNow();
        }
    }

    private void sendStdio(OutputStream out, String method, Map<String, Object> params, boolean expectResponse) throws Exception {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("jsonrpc", "2.0");
        boolean notification = method.startsWith("notifications/");
        int id = RPC_ID.incrementAndGet();
        if (!notification) msg.put("id", id);
        msg.put("method", method);
        if (params != null) msg.put("params", params);
        else if (!notification) msg.put("params", new LinkedHashMap<>());
        out.write((objectMapper.writeValueAsString(msg) + "\n").getBytes(StandardCharsets.UTF_8));
        out.flush();
    }

    private JsonNode readStdioResponse(BufferedReader reader, ExecutorService pool, int timeout) throws Exception {
        long deadline = System.currentTimeMillis() + timeout;
        while (System.currentTimeMillis() < deadline) {
            long remain = Math.max(100, deadline - System.currentTimeMillis());
            Future<String> lineFuture = pool.submit(reader::readLine);
            String line;
            try {
                line = lineFuture.get(remain, TimeUnit.MILLISECONDS);
            } catch (java.util.concurrent.TimeoutException te) {
                lineFuture.cancel(true);
                return null;
            }
            if (line == null) return null;
            line = line.trim();
            if (!line.startsWith("{")) continue;
            try {
                JsonNode node = objectMapper.readTree(line);
                if (node.has("result") || node.has("error")) return node;
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    // ==================== JSON-RPC / HTTP 公共工具 ====================

    private Map<String, Object> initializeParams() {
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("protocolVersion", MCP_PROTOCOL_VERSION);
        params.put("capabilities", new LinkedHashMap<>());
        Map<String, Object> client = new LinkedHashMap<>();
        client.put("name", "NexusRAG");
        client.put("version", "2.10.0");
        params.put("clientInfo", client);
        return params;
    }

    private Map<String, Object> toolsCallParams(String remoteName, Map<String, Object> arguments) {
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("name", remoteName);
        params.put("arguments", arguments != null ? arguments : new LinkedHashMap<>());
        return params;
    }

    private HttpClient newHttpClient(int timeoutMs) {
        return HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.max(1000, Math.min(timeoutMs, 60_000))))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    private void applyHeaders(HttpRequest.Builder rb, Map<String, String> headers) {
        if (headers == null) return;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (!StringUtils.hasText(e.getKey()) || e.getValue() == null) continue;
            String lower = e.getKey().trim().toLowerCase(Locale.ROOT);
            if (FORBIDDEN_HEADERS.contains(lower)) continue;
            try {
                rb.header(e.getKey().trim(), e.getValue());
            } catch (IllegalArgumentException ignored) {
                // 受限头（如 connection）被 JDK 拒绝时跳过
            }
        }
    }

    private JsonNode parseRpcBody(String body, String contentType) {
        return parseRpcBody(body, contentType, null);
    }

    private JsonNode parseRpcBody(String body, String contentType, Integer expectedId) {
        if (!StringUtils.hasText(body)) return null;
        String trimmed = body.trim();
        boolean sse = contentType != null && contentType.toLowerCase(Locale.ROOT).contains("text/event-stream")
                || trimmed.startsWith("event:") || trimmed.startsWith("data:");
        if (sse) {
            List<JsonNode> candidates = new ArrayList<>();
            StringBuilder data = new StringBuilder();
            for (String line : trimmed.split("\\r?\\n")) {
                if (line.isEmpty()) {
                    addSseCandidate(candidates, data.toString());
                    data.setLength(0);
                } else if (line.startsWith("data:")) {
                    if (data.length() > 0) data.append('\n');
                    data.append(line.substring(5).trim());
                }
            }
            addSseCandidate(candidates, data.toString());
            JsonNode first = null;
            for (JsonNode c : candidates) {
                if (first == null) first = c;
                if (expectedId != null && c.has("id") && c.get("id").asInt() == expectedId) return c;
            }
            return first;
        }
        try {
            JsonNode node = objectMapper.readTree(trimmed);
            if (node != null && node.isArray() && expectedId != null) {
                for (JsonNode item : node) {
                    if (item.has("id") && item.get("id").asInt() == expectedId) return item;
                }
            }
            return node;
        } catch (Exception e) {
            return null;
        }
    }

    private void addSseCandidate(List<JsonNode> candidates, String data) {
        if (!StringUtils.hasText(data)) return;
        String d = data.trim();
        if (!d.startsWith("{") && !d.startsWith("[")) return;
        try {
            JsonNode node = objectMapper.readTree(d);
            if (node != null) candidates.add(node);
        } catch (Exception ignored) {
        }
    }

    private JsonNode unwrapResult(RpcResult res) {
        if (res == null || res.root == null) return null;
        JsonNode root = res.root;
        if (root.has("result")) return root.get("result");
        return root;
    }

    private String formatRpcResult(JsonNode root) {
        if (root == null) return "";
        if (root.has("error") && !root.get("error").isNull()) {
            return "MCP 工具调用返回错误: " + root.get("error").toString();
        }
        if (root.has("result")) {
            JsonNode result = root.get("result");
            if (result.isTextual()) return result.asText();
            // MCP tools/call 标准结果：{content:[{type:"text",text:"..."}]}
            if (result.has("content") && result.get("content").isArray()) {
                StringBuilder sb = new StringBuilder();
                for (JsonNode item : result.get("content")) {
                    if (item.has("text")) {
                        if (sb.length() > 0) sb.append('\n');
                        sb.append(item.get("text").asText());
                    }
                }
                if (sb.length() > 0) return sb.toString();
            }
            return result.toString();
        }
        return root.toString();
    }

    private String formatToolCallResult(String toolName, RpcResult res) {
        if (res == null || res.root == null) return "";
        if (res.root.has("error") && !res.root.get("error").isNull()) {
            throw new BizException(400, "MCP 服务返回错误：" + abbreviate(res.root.get("error").toString(), 300));
        }
        return formatRpcResult(res.root);
    }

    private String validateArgumentsAgainstSchema(McpToolDefinition def, Map<String, Object> arguments) {
        if (!StringUtils.hasText(def.getInputSchema())) return null;
        try {
            JsonNode schema = objectMapper.readTree(def.getInputSchema());
            if (schema == null || !schema.isObject()) return null;
            JsonNode required = schema.get("required");
            if (required != null && required.isArray()) {
                for (JsonNode r : required) {
                    String field = r.asText();
                    if (!arguments.containsKey(field) || arguments.get(field) == null) {
                        return "缺少必填参数「" + field + "」（请按工具参数 Schema 填写）";
                    }
                }
            }
            JsonNode props = schema.get("properties");
            if (props != null && props.isObject()) {
                var it = props.fields();
                while (it.hasNext()) {
                    var entry = it.next();
                    String field = entry.getKey();
                    JsonNode prop = entry.getValue();
                    if (!arguments.containsKey(field) || arguments.get(field) == null) continue;
                    String type = prop.hasNonNull("type") ? prop.get("type").asText() : "";
                    Object val = arguments.get(field);
                    boolean ok = switch (type) {
                        case "string" -> val instanceof String;
                        case "number" -> val instanceof Number;
                        case "integer" -> val instanceof Integer || val instanceof Long || (val instanceof Number n && n.doubleValue() == Math.rint(n.doubleValue()));
                        case "boolean" -> val instanceof Boolean;
                        case "object" -> val instanceof Map;
                        case "array" -> val instanceof List;
                        default -> true;
                    };
                    if (!ok) {
                        return "参数「" + field + "」类型应为 " + type;
                    }
                }
            }
            return null;
        } catch (Exception e) {
            return null;
        }
    }

    private int normalizeTimeout(Integer timeoutMs, int defaultMs) {
        if (timeoutMs == null) return defaultMs;
        if (timeoutMs < 1000 || timeoutMs > 60_000) {
            throw new BizException(400, "调用超时需在 1000 到 60000 毫秒之间，当前值：" + timeoutMs);
        }
        return timeoutMs;
    }

    private String urlEncode(String s) {
        return java.net.URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private String abbreviate(String s, int max) {
        if (s == null) return "";
        String t = s.trim().replaceAll("\\s+", " ");
        return t.length() > max ? t.substring(0, max) + "..." : t;
    }

    private String localizeRemoteError(String prefix, Exception e) {
        String msg = e.getMessage() != null ? e.getMessage() : "";
        if (msg.contains("超时") || msg.contains("timeout") || e instanceof java.net.http.HttpTimeoutException) {
            return prefix + "：请求超时，请检查端点可达性或调大超时时间";
        }
        if (e instanceof UpstreamHttpException u) {
            if (u.status == 401 || u.status == 403) return prefix + "：远端返回 " + u.status + "，请检查鉴权请求头（如 Authorization）";
            if (u.status == 404 || u.status == 405) return prefix + "：远端返回 " + u.status + "，该端点可能不支持 MCP Streamable HTTP / tools/list，请确认传输方式与 URL";
            return prefix + "：远端返回 HTTP " + u.status;
        }
        if (msg.contains("重定向")) return prefix + "：" + msg;
        return prefix + "：" + (msg.length() > 200 ? msg.substring(0, 200) : msg);
    }

    private void closeQuietly(SseLegacySession session) {
        if (session != null) session.close();
    }

    private void closeQuietly(InputStream in) {
        if (in == null) return;
        try {
            in.close();
        } catch (Exception ignored) {
        }
    }

    /** 调用失败信息本地化（C-8）：不把英文异常原文直接抛给用户面板；保留 HTTP 状态与上游响应片段便于排障 */
    private String localizeInvokeError(String toolName, Exception e, Integer httpStatus, String responseBody) {
        String msg = e.getMessage() != null ? e.getMessage().toLowerCase(Locale.ROOT) : "";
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
                return "调用工具「" + toolName + "」失败：目标服务返回 " + httpStatus + "，请检查请求方法（GET/POST）、传输方式与参数/JSON-RPC 格式是否正确。" + detail;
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
        if (msg.contains("timeout") || msg.contains("timed out") || e instanceof java.net.SocketTimeoutException
                || e instanceof java.net.http.HttpTimeoutException) {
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

    // ==================== 内部数据结构 ====================

    private static class RpcResult {
        JsonNode root;
        String sessionId;
    }

    private static class StreamableSession {
        String sessionId;
        JsonNode initResult;
        boolean initialized = true;
    }

    private static class SseEvent {
        final String event;
        final String data;

        SseEvent(String event, String data) {
            this.event = event;
            this.data = data;
        }
    }

    private static class UpstreamHttpException extends RuntimeException {
        final int status;
        final String body;

        UpstreamHttpException(int status, String body) {
            super("HTTP " + status);
            this.status = status;
            this.body = body;
        }
    }
}
