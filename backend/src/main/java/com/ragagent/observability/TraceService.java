package com.ragagent.observability;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class TraceService {

    private final RagTraceMapper traceMapper;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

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

    public RagTrace getTrace(Long id, Long tenantId) {
        return traceMapper.selectOne(new LambdaQueryWrapper<RagTrace>()
                .eq(RagTrace::getId, id)
                .eq(RagTrace::getTenantId, tenantId)
                .last("LIMIT 1"));
    }

    public List<RagTrace> listTraces(Long tenantId, int limit) {
        int safeLimit = Math.min(Math.max(limit, 1), 100);
        return traceMapper.selectList(new LambdaQueryWrapper<RagTrace>()
                .eq(RagTrace::getTenantId, tenantId)
                .orderByDesc(RagTrace::getCreatedAt)
                .last("LIMIT " + safeLimit));
    }
}
