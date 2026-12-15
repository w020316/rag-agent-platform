package com.ragagent.observability;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.security.TenantContext;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/traces")
@RequiredArgsConstructor
public class TraceController {

    private final TraceService traceService;
    private final ObjectMapper objectMapper;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @Data
    @AllArgsConstructor
    public static class TraceItem {
        private Long id;
        private Long conversationId;
        private Long kbId;
        private String conversationTitle;
        private String kbName;
        private String query;
        private List<Long> chunkIds;
        private Long latencyMs;
        private Integer tokenUsage;
        private LocalDateTime createdAt;
        private List<Map<String, Object>> chunkDetails;
        private List<Map<String, Object>> rerankScores;
    }

    @GetMapping
    public ApiResponse<List<TraceItem>> list(@RequestParam(defaultValue = "20") int limit) {
        Long tenantId = TenantContext.getTenantId();
        List<RagTrace> traces = traceService.listTraces(tenantId, limit);
        List<TraceItem> items = traces.stream().map(t -> toItem(t, tenantId)).toList();
        return ApiResponse.ok(items);
    }

    @GetMapping("/{id}")
    public ApiResponse<TraceItem> detail(@PathVariable Long id) {
        Long tenantId = TenantContext.getTenantId();
        RagTrace trace = traceService.getTrace(id, tenantId);
        if (trace == null) {
            throw new com.ragagent.common.BizException(404, "Trace 不存在或无权限");
        }
        return ApiResponse.ok(toItem(trace, tenantId));
    }

    private TraceItem toItem(RagTrace t, Long tenantId) {
        List<Long> chunkIds = parseChunkIds(t.getRetrievedChunkIds());
        List<Map<String, Object>> chunkDetails = loadChunkDetails(tenantId, chunkIds);
        List<Map<String, Object>> scores = parseMapList(t.getRerankScores());
        return new TraceItem(
                t.getId(),
                t.getConversationId(),
                t.getKbId(),
                resolveConversationTitle(tenantId, t.getConversationId()),
                resolveKbName(tenantId, t.getKbId()),
                t.getQuery(),
                chunkIds,
                t.getLatencyMs(),
                t.getTokenUsage(),
                t.getCreatedAt(),
                chunkDetails,
                scores
        );
    }

    private String resolveConversationTitle(Long tenantId, Long conversationId) {
        if (conversationId == null) return null;
        try {
            List<String> titles = jdbcTemplate.query(
                    "SELECT title FROM conversation WHERE id = ? AND tenant_id = ?",
                    (rs, rowNum) -> rs.getString("title"), conversationId, tenantId);
            return titles.isEmpty() ? null : titles.get(0);
        } catch (Exception e) {
            return null;
        }
    }

    private String resolveKbName(Long tenantId, Long kbId) {
        if (kbId == null) return null;
        try {
            List<String> names = jdbcTemplate.query(
                    "SELECT name FROM knowledge_base WHERE id = ? AND tenant_id = ?",
                    (rs, rowNum) -> rs.getString("name"), kbId, tenantId);
            return names.isEmpty() ? null : names.get(0);
        } catch (Exception e) {
            return null;
        }
    }

    private List<Map<String, Object>> loadChunkDetails(Long tenantId, List<Long> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        String placeholders = String.join(",", java.util.Collections.nCopies(ids.size(), "?"));
        List<Object> args = new java.util.ArrayList<>();
        args.add(tenantId);
        args.addAll(ids);
        java.util.Map<Long, Map<String, Object>> byId = new java.util.HashMap<>();
        jdbcTemplate.query(
                "SELECT c.id, c.doc_id, c.chunk_index, c.kb_id, d.file_name FROM kb_chunk c "
                        + "LEFT JOIN kb_document d ON d.id = c.doc_id "
                        + "WHERE c.tenant_id = ? AND c.id IN (" + placeholders + ")",
                rs -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    long cid = rs.getLong("id");
                    m.put("chunkId", cid);
                    m.put("docId", rs.getObject("doc_id"));
                    m.put("kbId", rs.getObject("kb_id"));
                    m.put("chunkIndex", rs.getObject("chunk_index"));
                    m.put("fileName", rs.getString("file_name"));
                    byId.put(cid, m);
                }, args.toArray());
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        for (Long id : ids) {
            Map<String, Object> hit = byId.get(id);
            if (hit != null) {
                out.add(hit);
            } else {
                Map<String, Object> missing = new java.util.LinkedHashMap<>();
                missing.put("chunkId", id);
                missing.put("fileName", null);
                missing.put("chunkIndex", null);
                missing.put("missing", true);
                out.add(missing);
            }
        }
        return out;
    }

    private List<Map<String, Object>> parseMapList(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private List<Long> parseChunkIds(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }
}
