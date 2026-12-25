package com.ragagent.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 孤儿外键数据扫描与幂等清理（父记录已删除但子表无外键约束导致残留）。
 * 只处理父记录确实不存在的引用，绝不触碰正常业务数据。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DataIntegrityService {

    private final JdbcTemplate jdbcTemplate;

    private static final String[] KB_TABLES = {
            "conversation", "chat_session", "rag_eval", "rag_eval_batch", "rag_trace", "kb_upload_session"
    };

    /** 返回各类孤儿数量与样本 ID（最多 10 个样本） */
    public Map<String, Object> scanOrphans() {
        Map<String, Object> result = new LinkedHashMap<>();
        for (String table : KB_TABLES) {
            String where = "t.kb_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id = t.kb_id)";
            putCountAndSamples(result, "kbOrphan_" + table, table, where);
        }
        putCountAndSamples(result, "convOrphan_rag_trace", "rag_trace",
                "t.conversation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM conversation c WHERE c.id = t.conversation_id)");
        // 孤儿 eval_batch_item 随孤儿 batch 统计
        String orphanItemsWhere = "batch_id IN (SELECT b.id FROM rag_eval_batch b WHERE b.kb_id IS NOT NULL "
                + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id = b.kb_id))";
        String allOrphanItemWhere = "(batch_id NOT IN (SELECT id FROM rag_eval_batch) OR batch_id IN ("
                + "SELECT b.id FROM rag_eval_batch b WHERE b.kb_id IS NOT NULL "
                + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id = b.kb_id)))";
        Long orphanItemCount = count("SELECT COUNT(*) FROM rag_eval_batch_item WHERE " + allOrphanItemWhere);
        result.put("orphanBatchItemCount", orphanItemCount);
        result.put("orphanBatchItemSamples", jdbcTemplate.queryForList(
                "SELECT id FROM rag_eval_batch_item WHERE " + allOrphanItemWhere + " LIMIT 10", Long.class));
        return result;
    }

    private void putCountAndSamples(Map<String, Object> out, String prefix, String table, String where) {
        out.put(prefix + "Count", count("SELECT COUNT(*) FROM " + table + " t WHERE " + where));
        try {
            out.put(prefix + "SampleIds", jdbcTemplate.queryForList(
                    "SELECT t.id FROM " + table + " t WHERE " + where + " LIMIT 10", Object.class));
        } catch (Exception e) {
            out.put(prefix + "SampleIds", List.of());
        }
    }

    private Long count(String sql) {
        try {
            Long n = jdbcTemplate.queryForObject(sql, Long.class);
            return n != null ? n : 0L;
        } catch (Exception e) {
            log.warn("Count query failed: {}", e.getMessage());
            return 0L;
        }
    }

    /** 执行幂等孤儿清理，返回各步清理/解绑行数 */
    @Transactional
    public Map<String, Integer> cleanupOrphans() {
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("conversationUnbound", jdbcTemplate.update(
                "UPDATE conversation SET kb_id=NULL WHERE kb_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id=conversation.kb_id)"));
        counts.put("chatSessionUnbound", jdbcTemplate.update(
                "UPDATE chat_session SET kb_id=NULL WHERE kb_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id=chat_session.kb_id)"));
        counts.put("traceKbUnbound", jdbcTemplate.update(
                "UPDATE rag_trace SET kb_id=NULL WHERE kb_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id=rag_trace.kb_id)"));
        String orphanBatchCondition = "b.kb_id IS NOT NULL AND NOT EXISTS "
                + "(SELECT 1 FROM knowledge_base k WHERE k.id=b.kb_id)";
        counts.put("evalBatchItemsDeleted", jdbcTemplate.update(
                "DELETE FROM rag_eval_batch_item WHERE batch_id IN "
                        + "(SELECT b.id FROM rag_eval_batch b WHERE " + orphanBatchCondition + ")"));
        counts.put("evalBatchesDeleted", jdbcTemplate.update(
                "DELETE FROM rag_eval_batch b WHERE b.kb_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id=b.kb_id)"));
        counts.put("evalsDeleted", jdbcTemplate.update(
                "DELETE FROM rag_eval WHERE kb_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id=rag_eval.kb_id)"));
        counts.put("orphanBatchItemsWithoutBatchDeleted", jdbcTemplate.update(
                "DELETE FROM rag_eval_batch_item WHERE batch_id NOT IN (SELECT id FROM rag_eval_batch)"));
        counts.put("traceConversationUnbound", jdbcTemplate.update(
                "UPDATE rag_trace SET conversation_id=NULL WHERE conversation_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM conversation c WHERE c.id=rag_trace.conversation_id)"));
        List<String> orphanUploadIds = jdbcTemplate.queryForList(
                "SELECT s.id FROM kb_upload_session s WHERE s.kb_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id=s.kb_id)", String.class);
        counts.put("uploadSessionsDeleted", jdbcTemplate.update(
                "DELETE FROM kb_upload_session WHERE kb_id IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM knowledge_base k WHERE k.id=kb_upload_session.kb_id)"));
        for (String id : orphanUploadIds) {
            cleanupTempDir(id);
        }
        return counts;
    }

    private void cleanupTempDir(String uploadId) {
        try {
            Path dir = Path.of(System.getProperty("java.io.tmpdir"), "nexusrag-uploads", uploadId);
            if (Files.exists(dir)) {
                try (var stream = Files.list(dir)) {
                    for (Path p : stream.toList()) {
                        Files.deleteIfExists(p);
                    }
                }
                Files.deleteIfExists(dir);
            }
        } catch (Exception e) {
            log.debug("Failed to cleanup temp dir for upload {}: {}", uploadId, e.getMessage());
        }
    }
}
