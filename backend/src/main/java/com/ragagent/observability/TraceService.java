package com.ragagent.observability;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

@Slf4j
@Service
public class TraceService {

    private final RagTraceMapper traceMapper;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    @Autowired(required = false)
    private com.ragagent.config.RuntimeConfigService runtimeConfig;

    private volatile long lastRetentionCleanupAt = 0L;
    private static final long RETENTION_CHECK_INTERVAL_MS = 10 * 60_000L;

    public TraceService(RagTraceMapper traceMapper, JdbcTemplate jdbcTemplate, ObjectMapper objectMapper) {
        this.traceMapper = traceMapper;
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
    }

    /** 保留原签名与 SQL：兼容既有调用与单测 */
    public void recordTrace(Long tenantId,
                            Long userId,
                            Long conversationId,
                            Long kbId,
                            String query,
                            List<Long> retrievedChunkIds,
                            List<Map<String, Object>> rerankScores,
                            long latencyMs,
                            int tokenUsage) {
        try {
            String chunkIdsJson = objectMapper.writeValueAsString(retrievedChunkIds != null ? retrievedChunkIds : List.of());
            String scoresJson = objectMapper.writeValueAsString(rerankScores != null ? rerankScores : List.of());
            jdbcTemplate.update(
                    "INSERT INTO rag_trace (tenant_id, user_id, conversation_id, kb_id, query, retrieved_chunk_ids, rerank_scores, latency_ms, token_usage) " +
                            "VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?)",
                    tenantId, userId, conversationId, kbId, query, chunkIdsJson, scoresJson, latencyMs, tokenUsage
            );
        } catch (JsonProcessingException e) {
            log.warn("Failed to serialize rag_trace payload: {}", e.getMessage());
        } catch (Exception e) {
            log.warn("Failed to record rag_trace: {}", e.getMessage());
        }
    }

    /** 扩展签名：附带库名快照、回答预览、检索/首 token 耗时与工具调用记录（均可空） */
    public void recordTrace(Long tenantId,
                            Long userId,
                            Long conversationId,
                            Long kbId,
                            String query,
                            List<Long> retrievedChunkIds,
                            List<Map<String, Object>> rerankScores,
                            long latencyMs,
                            int tokenUsage,
                            String kbName,
                            String answerPreview,
                            Long retrievalMs,
                            Long ttftMs,
                            Object toolCalls) {
        maybeCleanupExpiredTraces();
        try {
            String chunkIdsJson = objectMapper.writeValueAsString(retrievedChunkIds != null ? retrievedChunkIds : List.of());
            String scoresJson = objectMapper.writeValueAsString(rerankScores != null ? rerankScores : List.of());
            String toolJson = toolCalls != null ? objectMapper.writeValueAsString(toolCalls) : null;
            String safeKbName = kbName != null && kbName.length() > 128 ? kbName.substring(0, 128) : kbName;
            jdbcTemplate.update(
                    "INSERT INTO rag_trace (tenant_id, user_id, conversation_id, kb_id, query, retrieved_chunk_ids, "
                            + "rerank_scores, latency_ms, token_usage, kb_name, answer_preview, retrieval_ms, ttft_ms, tool_calls_json) "
                            + "VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?, ?, ?)",
                    tenantId, userId, conversationId, kbId, query, chunkIdsJson, scoresJson, latencyMs, tokenUsage,
                    safeKbName, answerPreview, retrievalMs, ttftMs, toolJson);
        } catch (Exception e) {
            // 兼容尚未完成列迁移的环境：降级为原始列写入，保证基础 trace 不丢
            log.warn("Extended rag_trace insert failed, fallback to base columns: {}", e.getMessage());
            recordTrace(tenantId, userId, conversationId, kbId, query, retrievedChunkIds, rerankScores, latencyMs, tokenUsage);
        }
    }

    public RagTrace getTrace(Long id, Long tenantId) {
        return getTrace(id, tenantId, null);
    }

    public RagTrace getTrace(Long id, Long tenantId, Long forcedUserId) {
        LambdaQueryWrapper<RagTrace> q = new LambdaQueryWrapper<RagTrace>()
                .eq(RagTrace::getId, id)
                .eq(RagTrace::getTenantId, tenantId);
        if (forcedUserId != null) q.eq(RagTrace::getUserId, forcedUserId);
        q.last("LIMIT 1");
        return traceMapper.selectOne(q);
    }

    /** 保留旧签名 */
    public List<RagTrace> listTraces(Long tenantId, int limit) {
        return listTraces(tenantId, null, null, limit);
    }

    /** forcedUserId 非空时强制只看本人（普通成员）；为空时 manager 可按 requestedUserId 筛选 */
    public List<RagTrace> listTraces(Long tenantId, Long forcedUserId, Long requestedUserId, int limit) {
        maybeCleanupExpiredTraces();
        int safeLimit = Math.min(Math.max(limit, 1), 100);
        LambdaQueryWrapper<RagTrace> q = new LambdaQueryWrapper<RagTrace>()
                .eq(RagTrace::getTenantId, tenantId);
        if (forcedUserId != null) {
            q.eq(RagTrace::getUserId, forcedUserId);
        } else if (requestedUserId != null) {
            q.eq(RagTrace::getUserId, requestedUserId);
        }
        q.orderByDesc(RagTrace::getCreatedAt).last("LIMIT " + safeLimit);
        return traceMapper.selectList(q);
    }

    public int deleteTrace(Long id, Long tenantId, Long currentUserId, boolean tenantManager) {
        maybeCleanupExpiredTraces();
        LambdaQueryWrapper<RagTrace> q = new LambdaQueryWrapper<RagTrace>()
                .eq(RagTrace::getId, id)
                .eq(RagTrace::getTenantId, tenantId);
        if (!tenantManager) q.eq(RagTrace::getUserId, currentUserId);
        return traceMapper.delete(q);
    }

    public int clearTraces(Long tenantId, Long currentUserId, boolean allTenant) {
        LambdaQueryWrapper<RagTrace> q = new LambdaQueryWrapper<RagTrace>()
                .eq(RagTrace::getTenantId, tenantId);
        if (!allTenant) q.eq(RagTrace::getUserId, currentUserId);
        return traceMapper.delete(q);
    }

    /** 限频惰性保留期清理：距上次尝试 >10 分钟才执行一次 */
    public synchronized void maybeCleanupExpiredTraces() {
        if (runtimeConfig == null) return;
        long now = System.currentTimeMillis();
        if (now - lastRetentionCleanupAt < RETENTION_CHECK_INTERVAL_MS) return;
        lastRetentionCleanupAt = now;
        try {
            jdbcTemplate.update("DELETE FROM rag_trace WHERE created_at < NOW() - make_interval(days => ?)",
                    runtimeConfig.getTraceRetentionDays());
        } catch (Exception e) {
            log.warn("Trace retention cleanup skipped: {}", e.getMessage());
        }
    }
}
