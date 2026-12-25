package com.ragagent.service;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DataIntegrityServiceTest {

    @Test
    void cleanupOrphansShouldOnlyUnbindOrDeleteOrphanReferencesInChildFirstOrder() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.update(anyString())).thenReturn(1);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of("u-1", "u-2"));

        DataIntegrityService service = new DataIntegrityService(jdbc);
        Map<String, Integer> result = service.cleanupOrphans();

        assertEquals(1, result.get("conversationUnbound"));
        assertEquals(1, result.get("uploadSessionsDeleted"));
        assertEquals(1, result.get("orphanBatchItemsWithoutBatchDeleted"));

        // 会话/Trace 解绑而非物理删除；评估批次先删子项再删父项
        verify(jdbc, never()).update(startsWith("DELETE FROM conversation"));
        InOrder order = inOrder(jdbc);
        order.verify(jdbc).update(startsWith("DELETE FROM rag_eval_batch_item WHERE batch_id IN"));
        order.verify(jdbc).update(startsWith("DELETE FROM rag_eval_batch b WHERE"));
    }

    @Test
    void scanOrphansShouldReturnAllExpectedBucketsWithoutFailingOnSampleErrors() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Long.class))).thenReturn(0L);
        when(jdbc.queryForList(anyString(), eq(Object.class))).thenReturn(List.of());
        DataIntegrityService service = new DataIntegrityService(jdbc);
        Map<String, Object> out = service.scanOrphans();
        assertTrue(out.containsKey("kbOrphan_conversationCount"));
        assertTrue(out.containsKey("kbOrphan_rag_traceCount"));
        assertTrue(out.containsKey("convOrphan_rag_traceCount"));
        assertTrue(out.containsKey("orphanBatchItemCount"));
    }
}
