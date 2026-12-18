package com.ragagent.agent;

import com.ragagent.kb.KbDocumentMapper;
import com.ragagent.kb.KnowledgeBase;
import com.ragagent.kb.KnowledgeBaseMapper;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

/**
 * v2.8.0 / P3-18 回归：getKnowledgeBaseStats 需返回知识库名称、已就绪文档数、失败文档数与分块总数，
 * 且分块统计查表失败时应降级为 0 而不是让工具调用抛异常。
 */
@ExtendWith(MockitoExtension.class)
class AgentToolsTest {

    @Mock
    private KnowledgeBaseMapper kbMapper;
    @Mock
    private KbDocumentMapper docMapper;
    @Mock
    private McpToolRegistry mcpToolRegistry;
    @Mock
    private JdbcTemplate jdbcTemplate;

    private AgentTools agentTools;

    @BeforeEach
    void setUp() {
        agentTools = new AgentTools(kbMapper, docMapper, mcpToolRegistry, jdbcTemplate);
        TenantContext.set(new TenantContext.UserPrincipal(1L, 7L, "u", "user", "MEMBER"));
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private KnowledgeBase kb(String name) {
        KnowledgeBase kb = new KnowledgeBase();
        kb.setId(10L);
        kb.setTenantId(7L);
        kb.setName(name);
        return kb;
    }

    @Test
    void stats_shouldIncludeReadyFailedAndChunkCounts() {
        when(kbMapper.selectOne(any())).thenReturn(kb("企业知识库"));
        when(docMapper.selectCount(any())).thenReturn(3L, 1L);
        when(jdbcTemplate.queryForObject(anyString(), eq(Long.class), eq(10L), eq(7L))).thenReturn(42L);

        String result = agentTools.getKnowledgeBaseStats(10L);

        assertTrue(result.contains("企业知识库"), result);
        assertTrue(result.contains("3 份已就绪文档"), result);
        assertTrue(result.contains("1 份处理失败文档"), result);
        assertTrue(result.contains("42 个分块索引"), result);
    }

    @Test
    void stats_whenChunkQueryFails_shouldDegradeToZeroChunks() {
        when(kbMapper.selectOne(any())).thenReturn(kb("降级知识库"));
        when(docMapper.selectCount(any())).thenReturn(2L, 0L);
        when(jdbcTemplate.queryForObject(anyString(), eq(Long.class), eq(10L), eq(7L)))
                .thenThrow(new RuntimeException("relation kb_chunk does not exist"));

        String result = agentTools.getKnowledgeBaseStats(10L);

        assertTrue(result.contains("2 份已就绪文档"), result);
        assertTrue(result.contains("0 份处理失败文档"), result);
        assertTrue(result.contains("0 个分块索引"), result);
    }

    @Test
    void stats_unknownOrOtherTenantKb_shouldReturnNotFoundMessage() {
        when(kbMapper.selectOne(any())).thenReturn(null);

        String result = agentTools.getKnowledgeBaseStats(999L);

        assertTrue(result.contains("未找到ID为 999 的知识库"), result);
    }

    @Test
    void stats_shouldScopeChunkQueryByTenant() {
        when(kbMapper.selectOne(any())).thenReturn(kb("租户隔离库"));
        when(docMapper.selectCount(any())).thenReturn(1L, 0L);
        when(jdbcTemplate.queryForObject(anyString(), eq(Long.class), eq(10L), eq(7L))).thenReturn(5L);

        String result = agentTools.getKnowledgeBaseStats(10L);
        assertTrue(result.contains("5 个分块索引"), result);
        // tenant_id 参数确为当前租户 7，而不是 null 或其他租户
        org.mockito.Mockito.verify(jdbcTemplate)
                .queryForObject(anyString(), eq(Long.class), eq(10L), eq(7L));
    }
}
