package com.ragagent.agent;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.kb.KbDocument;
import com.ragagent.kb.KbDocumentMapper;
import com.ragagent.kb.KnowledgeBase;
import com.ragagent.kb.KnowledgeBaseMapper;
import com.ragagent.security.TenantContext;
import dev.langchain4j.agent.tool.P;
import dev.langchain4j.agent.tool.Tool;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.stream.Collectors;

@Component
@RequiredArgsConstructor
public class AgentTools {

    private static final DateTimeFormatter TIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final KnowledgeBaseMapper kbMapper;
    private final KbDocumentMapper docMapper;
    private final McpToolRegistry mcpToolRegistry;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    /** 业务时区：默认 Asia/Shanghai，避免服务器 UTC 时间被直接当作本地时间作答 */
    @Value("${app.timezone:Asia/Shanghai}")
    private String timezone;

    @Tool("获取当前本地时间（按 Asia/Shanghai 时区，返回北京时间与 UTC 偏移），用于回答与时间、日期相关的问题")
    public String getCurrentTime() {
        ZoneId zone = resolveZone();
        ZonedDateTime now = ZonedDateTime.now(zone);
        String zoneLabel = "Asia/Shanghai".equals(zone.getId()) ? "北京时间" : zone.getId();
        return now.format(TIME_FORMAT) + "（" + zoneLabel + "，" + now.getOffset() + "）";
    }

    private ZoneId resolveZone() {
        try {
            return ZoneId.of(timezone);
        } catch (Exception e) {
            return ZoneId.of("Asia/Shanghai");
        }
    }

    @Tool("查询指定知识库的文档统计信息：知识库名称、已就绪文档数、失败文档数与分块（切片）总数")
    public String getKnowledgeBaseStats(@P("知识库ID") Long kbId) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            return "未找到ID为 " + kbId + " 的知识库";
        }
        Long docCount = docMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .eq(KbDocument::getStatus, "READY"));
        Long failedCount = docMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .eq(KbDocument::getStatus, "FAILED"));
        Long chunkCount;
        try {
            chunkCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM kb_chunk WHERE kb_id = ? AND tenant_id = ?",
                    Long.class, kbId, tenantId);
        } catch (Exception e) {
            chunkCount = null;
        }
        return String.format("知识库「%s」共有 %d 份已就绪文档、%d 份处理失败文档，已建立 %d 个分块索引。",
                kb.getName(),
                docCount != null ? docCount : 0L,
                failedCount != null ? failedCount : 0L,
                chunkCount != null ? chunkCount : 0L);
    }

    @Tool("列出当前租户已启用的外部 MCP 工具及其功能描述与参数 Schema")
    public String listMcpTools() {
        return listMcpTools( java.util.Set.of());
    }

    /** 供会话级临时禁用工具时过滤展示列表（非 @Tool 方法，不暴露给模型） */
    public String listMcpTools(java.util.Set<String> excluded) {
        List<McpToolRegistry.McpToolDefinition> tools = mcpToolRegistry.listEnabledTools(TenantContext.getTenantId());
        if (excluded != null && !excluded.isEmpty()) {
            tools = tools.stream()
                    .filter(t -> !excluded.contains(t.getName()) && !excluded.contains("callMcpTool:" + t.getName()))
                    .toList();
        }
        if (tools.isEmpty()) {
            return "当前没有已启用的外部 MCP 工具。";
        }
        return tools.stream()
                .map(t -> {
                    String line = String.format("- %s: %s", t.getName(),
                            t.getDescription() != null ? t.getDescription() : "");
                    if (t.getInputSchema() != null && !t.getInputSchema().isBlank()) {
                        // 附上参数 Schema，Agent 可据此构造 callMcpTool 的 argumentsJson
                        line += "\n  参数 Schema（构造 argumentsJson 时必须遵守）: " + t.getInputSchema();
                    }
                    return line;
                })
                .collect(Collectors.joining("\n"));
    }

    @Tool("调用当前租户已注册的外部 MCP 工具，传入工具名称和 JSON 格式的参数")
    public String callMcpTool(@P("MCP 工具名称") String toolName,
                              @P("JSON 格式的参数字符串，例如 {\"query\":\"test\"}") String argumentsJson) {
        return mcpToolRegistry.invokeTool(TenantContext.getTenantId(), toolName, argumentsJson);
    }
}
