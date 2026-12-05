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

@Component
@RequiredArgsConstructor
public class AgentTools {

    private final KnowledgeBaseMapper kbMapper;
    private final KbDocumentMapper docMapper;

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
}
