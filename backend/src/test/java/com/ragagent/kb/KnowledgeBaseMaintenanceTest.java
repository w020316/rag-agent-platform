package com.ragagent.kb;

import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.config.RuntimeConfigService;
import com.ragagent.observability.AuditService;
import com.ragagent.rag.HybridSearchService;
import com.ragagent.rag.RerankService;
import com.ragagent.security.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatchers;
import org.mockito.InOrder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class KnowledgeBaseMaintenanceTest {

    private KnowledgeBaseMapper kbMapper;
    private KbDocumentMapper docMapper;
    private JdbcTemplate jdbcTemplate;
    private AuditService auditService;
    private RuntimeConfigService runtimeConfig;
    private HybridSearchService hybridSearchService;
    private RerankService rerankService;
    private KnowledgeBaseController controller;

    @BeforeEach
    void setUp() {
        kbMapper = mock(KnowledgeBaseMapper.class);
        docMapper = mock(KbDocumentMapper.class);
        jdbcTemplate = mock(JdbcTemplate.class);
        auditService = mock(AuditService.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        hybridSearchService = mock(HybridSearchService.class);
        rerankService = mock(RerankService.class);
        controller = new KnowledgeBaseController(kbMapper, docMapper,
                mock(DocumentIngestService.class), mock(DocumentParserService.class),
                hybridSearchService, rerankService, jdbcTemplate, auditService, runtimeConfig);
        TenantContext.set(new TenantContext.UserPrincipal(7L, 2L, "owner", "user", "OWNER"));
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private KnowledgeBase kb() {
        KnowledgeBase kb = new KnowledgeBase();
        kb.setId(5L);
        kb.setTenantId(2L);
        kb.setName("产品手册库");
        kb.setChunkSize(500);
        kb.setChunkOverlap(80);
        return kb;
    }

    @Test
    @SuppressWarnings("unchecked")
    void deleteKbShouldUnbindConversationsAndTracesAndCleanDependents() {
        when(kbMapper.selectOne(any())).thenReturn(kb());
        when(jdbcTemplate.queryForObject(anyString(), eq(Long.class), any(Object[].class))).thenReturn(4L);
        when(jdbcTemplate.queryForList(contains("SELECT id FROM kb_upload_session"), eq(String.class), any(Object[].class)))
                .thenReturn(List.of("up-1", "up-2"));
        when(jdbcTemplate.update(anyString(), any(Object[].class))).thenAnswer(inv -> {
            String sql = inv.getArgument(0);
            if (sql.startsWith("UPDATE conversation SET kb_id = NULL")) return 2;
            if (sql.startsWith("DELETE FROM rag_eval WHERE")) return 3;
            return 1;
        });

        ApiResponse<Map<String, Object>> resp = controller.deleteKb(5L);
        Map<String, Object> data = resp.getData();
        assertEquals(2, data.get("unboundConversations"));
        assertEquals(3, data.get("deletedEvaluations"));
        assertEquals(4L, data.get("conversations"));

        // 会话只解绑不删除，Trace 保留 kb_name 快照后解绑
        verify(jdbcTemplate).update(startsWith("UPDATE conversation SET kb_id = NULL"), any(Object[].class));
        verify(jdbcTemplate).update(contains("kb_name = COALESCE(kb_name, ?)"), any(Object[].class));
        verify(jdbcTemplate, never()).update(startsWith("DELETE FROM conversation "), any(Object[].class));
        verify(jdbcTemplate).update(startsWith("DELETE FROM kb_upload_session"), any(Object[].class));
        verify(jdbcTemplate).update(startsWith("DELETE FROM kb_chunk"), any(Object[].class));

        InOrder order = inOrder(jdbcTemplate);
        order.verify(jdbcTemplate).update(startsWith("DELETE FROM rag_eval_batch_item"), any(Object[].class));
        order.verify(jdbcTemplate).update(startsWith("DELETE FROM rag_eval_batch WHERE"), any(Object[].class));
        verify(auditService).log(eq("KB_DELETE"), eq("KNOWLEDGE_BASE"), eq(5L), anyString());
    }

    @Test
    @SuppressWarnings("unchecked")
    void cancelUploadShouldBeIdempotentTombstoneAndExcludedFromResume() {
        when(jdbcTemplate.query(contains("FROM kb_upload_session WHERE id = ?"),
                ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), any(Object[].class)))
                .thenReturn(List.of(Map.of("uploadId", "u123", "fileName", "a.pdf", "fileSize", 20480000L,
                        "totalParts", 4, "status", "UPLOADING")))
                .thenReturn(List.of(Map.of("uploadId", "u123", "fileName", "a.pdf", "fileSize", 20480000L,
                        "totalParts", 4, "status", "CANCELLED")));
        when(jdbcTemplate.update(anyString(), any(Object[].class))).thenReturn(1);

        assertEquals(200, controller.cancelUpload(5L, "u123").getCode());
        assertEquals(200, controller.cancelUpload(5L, "u123").getCode(), "重复取消已取消会话必须幂等成功");

        ArgumentCaptor<String> sqlCap = ArgumentCaptor.forClass(String.class);
        verify(jdbcTemplate, times(1)).update(sqlCap.capture(), any(Object[].class));
        assertTrue(sqlCap.getValue().contains("status = 'CANCELLED'"));
        verify(jdbcTemplate, never()).update(startsWith("DELETE FROM kb_upload_session"), any(Object[].class));

        // 续传查询必须排除 CANCELLED 状态
        when(kbMapper.selectOne(any())).thenReturn(kb());
        when(jdbcTemplate.query(contains("SELECT id, total_parts FROM kb_upload_session"),
                ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), any(Object[].class))).thenReturn(List.of());
        controller.resumeUpload(5L, "a.pdf", 20480000L);
        ArgumentCaptor<String> resumeSql = ArgumentCaptor.forClass(String.class);
        verify(jdbcTemplate, atLeastOnce()).query(resumeSql.capture(),
                ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), any(Object[].class));
        assertTrue(resumeSql.getAllValues().stream().anyMatch(s -> s.contains("COALESCE(status, 'UPLOADING') <> 'CANCELLED'")));
    }

    @Test
    void chunkConfigAndDisplayNameShouldRejectOutOfBoundsAndControlChars() {
        when(kbMapper.selectCount(any())).thenReturn(0L);
        KnowledgeBaseController.CreateKbReq badSize = new KnowledgeBaseController.CreateKbReq();
        badSize.setName("新库");
        badSize.setChunkSize(50);
        assertEquals(400, assertThrows(BizException.class, () -> controller.create(badSize)).getCode());

        KnowledgeBaseController.CreateKbReq badOverlap = new KnowledgeBaseController.CreateKbReq();
        badOverlap.setName("新库");
        badOverlap.setChunkSize(200);
        badOverlap.setChunkOverlap(150);
        assertEquals(400, assertThrows(BizException.class, () -> controller.create(badOverlap)).getCode());

        KnowledgeBaseController.CreateKbReq badName = new KnowledgeBaseController.CreateKbReq();
        badName.setName("坏名<script>");
        assertEquals(400, assertThrows(BizException.class, () -> controller.create(badName)).getCode());

        KnowledgeBaseController.CreateKbReq newlineName = new KnowledgeBaseController.CreateKbReq();
        newlineName.setName("第一行\n第二行");
        assertEquals(400, assertThrows(BizException.class, () -> controller.create(newlineName)).getCode());
    }

    @Test
    void searchDebugShouldUseExactCodeExemptionForBelowThreshold() {
        when(kbMapper.selectOne(any())).thenReturn(kb());
        HybridSearchService.RetrievedChunk raw = new HybridSearchService.RetrievedChunk(1L, 1L, "POLAR-771 参数", 0.5, 0.3, null);
        when(hybridSearchService.search(eq(5L), eq(2L), anyString(), anyInt())).thenReturn(List.of(raw));
        RerankService.RerankResult rr = new RerankService.RerankResult(1L, 1L, "a.md", "POLAR-771 参数", 0.5, 0.33, 0.3, 0.1, 0.33);
        rr.setExactCodeHit(true);
        rr.setLexicalFallback(false);
        when(rerankService.rerank(anyString(), anyList(), anyInt(), anyDouble())).thenReturn(List.of(rr));
        when(rerankService.isExternalRerankEnabled()).thenReturn(false);
        when(hybridSearchService.getEmbeddingModelName()).thenReturn("test-emb");
        when(hybridSearchService.getEmbeddingDimension()).thenReturn(1024);
        when(runtimeConfig.getMinScore()).thenReturn(0.5);

        KnowledgeBaseController.SearchDebugReq req = new KnowledgeBaseController.SearchDebugReq();
        req.setQuery("POLAR-771");
        KnowledgeBaseController.SearchDebugResp resp = controller.searchDebug(5L, req).getData();
        assertEquals(1L, resp.getHitCount());
        assertEquals(Boolean.FALSE, resp.getChunks().get(0).getBelowThreshold());
        assertEquals(0.5, resp.getMinScore());
    }
}
