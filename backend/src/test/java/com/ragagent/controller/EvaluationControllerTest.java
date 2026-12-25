package com.ragagent.controller;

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

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class EvaluationControllerTest {

    private JdbcTemplate jdbcTemplate;
    private AuditService auditService;
    private EvaluationController controller;

    @BeforeEach
    void setUp() {
        jdbcTemplate = mock(JdbcTemplate.class);
        auditService = mock(AuditService.class);
        controller = new EvaluationController(jdbcTemplate, mock(HybridSearchService.class),
                mock(RerankService.class), mock(RuntimeConfigService.class), auditService);
        TenantContext.set(new TenantContext.UserPrincipal(5L, 1L, "member", "user", "MEMBER"));
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private static List<Map<String, Object>> ann(Object... pairs) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (int i = 0; i < pairs.length; i += 2) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("chunkId", pairs[i]);
            m.put("relevant", pairs[i + 1]);
            list.add(m);
        }
        return list;
    }

    @Test
    void computeMetricsShouldUseFixedTopKDenominatorAndIgnoreUnannotated() {
        EvaluationController.ComputedMetrics cm = EvaluationController.computeMetrics(
                5, List.of(10L, 20L, 30L, 40L, 50L, 60L), ann(10L, false, 20L, true));
        // 前 5 中只有 20L 命中相关，分母固定 K=5；第 6 名的命中不计入 topK
        assertEquals(0.2, cm.precisionK());
        assertEquals(0.5, cm.mrr());
        assertEquals(2, cm.annotatedCount());
        assertEquals(0.5, cm.annotatedPrecision());

        // 实际只返回 3 条，K=5 时分母仍为 5
        EvaluationController.ComputedMetrics shortRes = EvaluationController.computeMetrics(
                5, List.of(8L, 7L, 10L), ann(10L, true));
        assertEquals(0.2, shortRes.precisionK());
        assertEquals(0.3333, shortRes.mrr());

        // 首个相关在第 6 位，超出 K=5 -> P=0、MRR=0
        EvaluationController.ComputedMetrics outOfK = EvaluationController.computeMetrics(
                5, List.of(1L, 2L, 3L, 4L, 5L, 10L), ann(10L, true));
        assertEquals(0.0, outOfK.precisionK());
        assertEquals(0.0, outOfK.mrr());

        // 零标注草稿不产出分数
        EvaluationController.ComputedMetrics draft = EvaluationController.computeMetrics(
                5, List.of(10L), ann(10L, null));
        assertNull(draft.precisionK());
        assertNull(draft.mrr());
        assertEquals(0, draft.annotatedCount());
        assertNull(draft.annotatedPrecision());
    }

    @Test
    @SuppressWarnings("unchecked")
    void saveShouldRecomputeAndIgnoreForgedClientMetricsAndValidateForeignKeys() {
        when(jdbcTemplate.queryForObject(contains("FROM knowledge_base WHERE id"), eq(Long.class), any(Object[].class)))
                .thenReturn(1L);
        when(jdbcTemplate.queryForObject(contains("FROM kb_chunk WHERE kb_id"), eq(Long.class), any(Object[].class)))
                .thenReturn(1L);
        when(jdbcTemplate.queryForObject(startsWith("INSERT INTO rag_eval"), eq(Long.class), any(Object[].class)))
                .thenReturn(77L);

        EvaluationController.SaveEvalReq req = new EvaluationController.SaveEvalReq();
        req.setKbId(3L);
        req.setQuery("保修政策");
        req.setTopK(5);
        req.setPrecisionK(9.99);
        req.setMrr(8.88);
        req.setRetrievedChunkIds(List.of(11L, 12L, 13L));
        req.setAnnotations(ann(12L, true));

        ApiResponse<EvaluationController.EvalItem> resp = controller.save(req);
        EvaluationController.EvalItem item = resp.getData();
        assertEquals(77L, item.getId());
        assertEquals(0.2, item.getPrecisionK());
        assertEquals(0.5, item.getMrr());
        assertEquals("v2", item.getMetricVersion());

        ArgumentCaptor<Object[]> argsCap = ArgumentCaptor.forClass(Object[].class);
        verify(jdbcTemplate).queryForObject(startsWith("INSERT INTO rag_eval"), eq(Long.class), argsCap.capture());
        Object[] sqlArgs = argsCap.getValue();
        assertEquals(0.2, sqlArgs[6]);
        assertEquals(0.5, sqlArgs[7]);
        assertEquals("v2", sqlArgs[10]);

        // 跨知识库/不存在的 chunkId 标注拒绝
        when(jdbcTemplate.queryForObject(contains("FROM kb_chunk WHERE kb_id"), eq(Long.class), any(Object[].class)))
                .thenReturn(0L);
        BizException badChunk = assertThrows(BizException.class, () -> controller.save(req));
        assertEquals(400, badChunk.getCode());

        // 越界 topK 直接 400
        req.setTopK(50);
        BizException badTopK = assertThrows(BizException.class, () -> controller.save(req));
        assertEquals(400, badTopK.getCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void memberShouldOnlyModifyOrDeleteOwnEvaluationsWhileManagerCanManageTenant() {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("userId", 99L);
        row.put("kbId", 3L);
        row.put("query", "原问题");
        row.put("topK", 5);
        row.put("createdAt", "2026-01-01 00:00:00");
        row.put("annotations", ann(10L, true));
        row.put("retrievedChunkIds", List.of(10L));

        // 非管理者：查询与更新 SQL 强制带 AND user_id = ?，查不到时抛 404
        when(jdbcTemplate.query(startsWith("SELECT id, user_id, kb_id"),
                ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), any(Object[].class))).thenReturn(List.of());
        EvaluationController.SaveEvalReq req = new EvaluationController.SaveEvalReq();
        req.setQuery("改后");
        BizException notFound = assertThrows(BizException.class, () -> controller.update(101L, req));
        assertEquals(404, notFound.getCode());

        ArgumentCaptor<String> sqlCap = ArgumentCaptor.forClass(String.class);
        verify(jdbcTemplate).query(sqlCap.capture(), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), any(Object[].class));
        assertTrue(sqlCap.getValue().contains("tenant_id = ? AND user_id = ?"));
        verify(jdbcTemplate, never()).update(startsWith("UPDATE rag_eval SET"), any(Object[].class));

        // 删除非本人记录 affected=0 -> 404
        when(jdbcTemplate.update(startsWith("DELETE FROM rag_eval WHERE id"), any(Object[].class))).thenReturn(0);
        assertEquals(404, assertThrows(BizException.class, () -> controller.delete(101L)).getCode());

        // 租户 OWNER 可管理本租户他人记录
        when(jdbcTemplate.queryForObject(contains("FROM kb_chunk"), eq(Long.class), any(Object[].class))).thenReturn(1L);
        TenantContext.set(new TenantContext.UserPrincipal(5L, 1L, "owner", "user", "OWNER"));
        when(jdbcTemplate.query(startsWith("SELECT id, user_id, kb_id"),
                ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), any(Object[].class))).thenReturn(List.of(row));
        when(jdbcTemplate.update(startsWith("UPDATE rag_eval SET"), any(Object[].class))).thenReturn(1);
        ApiResponse<EvaluationController.EvalItem> updated = controller.update(101L, req);
        assertEquals("改后", updated.getData().getQuery());

        verify(jdbcTemplate).update(argThat((String s) -> s.startsWith("UPDATE rag_eval SET")), any(Object[].class));
        assertEquals("改后", updated.getData().getQuery());
    }

    @Test
    void deleteBatchShouldDeleteItemsBeforeBatchWithOwnerScope() {
        when(jdbcTemplate.update(anyString(), any(Object[].class))).thenReturn(1);
        controller.deleteBatch(88L);
        InOrder order = inOrder(jdbcTemplate);
        order.verify(jdbcTemplate).update(startsWith("DELETE FROM rag_eval_batch_item"), any(Object[].class));
        order.verify(jdbcTemplate).update(startsWith("DELETE FROM rag_eval_batch WHERE id"), any(Object[].class));

        clearInvocations(jdbcTemplate);
        TenantContext.set(new TenantContext.UserPrincipal(5L, 1L, "owner", "user", "OWNER"));
        when(jdbcTemplate.update(anyString(), any(Object[].class))).thenReturn(0);
        assertEquals(404, assertThrows(BizException.class, () -> controller.deleteBatch(88L)).getCode());
        ArgumentCaptor<String> sqlCap = ArgumentCaptor.forClass(String.class);
        verify(jdbcTemplate, atLeastOnce()).update(sqlCap.capture(), any(Object[].class));
        assertTrue(sqlCap.getAllValues().stream().noneMatch(s -> s.contains("user_id = ?")));
        assertTrue(sqlCap.getAllValues().stream().allMatch(s -> s.contains("tenant_id = ?")));
    }
}
