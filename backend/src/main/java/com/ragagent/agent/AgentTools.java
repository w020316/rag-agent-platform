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
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.stream.Collectors;

@Component
@RequiredArgsConstructor
public class AgentTools {

    private final KnowledgeBaseMapper kbMapper;
    private final KbDocumentMapper docMapper;
    private final McpToolRegistry mcpToolRegistry;

    @Tool("获取当前系统时间，用于回答与时间、日期相关的问题")
    public String getCurrentTime() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
    }

    @Tool("查询指定知识库的文档统计信息，包括名称和已就绪的文档数量")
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
        return String.format("知识库「%s」共有 %d 份已就绪文档。", kb.getName(), docCount);
    }

    @Tool("列出当前租户已注册的外部 MCP 工具及其功能描述")
    public String listMcpTools() {
        List<McpToolRegistry.McpToolDefinition> tools = mcpToolRegistry.listTools(TenantContext.getTenantId());
        if (tools.isEmpty()) {
            return "当前没有已注册的外部 MCP 工具。";
        }
        return tools.stream()
                .map(t -> String.format("- %s: %s", t.getName(), t.getDescription()))
                .collect(Collectors.joining("\n"));
    }

    @Tool("调用当前租户已注册的外部 MCP 工具，传入工具名称和 JSON 格式的参数")
    public String callMcpTool(@P("MCP 工具名称") String toolName,
                              @P("JSON 格式的参数字符串，例如 {\"query\":\"test\"}") String argumentsJson) {
        return mcpToolRegistry.invokeTool(TenantContext.getTenantId(), toolName, argumentsJson);
    }
}
