package com.ragagent.observability;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.security.TenantContext;
import lombok.Data;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/traces")
public class TraceController {

    private final TraceService traceService;
    private final ObjectMapper objectMapper;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @Autowired(required = false)
    private AuditService auditService;

    public TraceController(TraceService traceService, ObjectMapper objectMapper,
                           org.springframework.jdbc.core.JdbcTemplate jdbcTemplate) {
        this.traceService = traceService;
        this.objectMapper = objectMapper;
        this.jdbcTemplate = jdbcTemplate;
    }

    @Data
    public static class TraceItem {
        private Long id;
        private Long userId;
        private Long conversationId;
        private Long kbId;
        private String conversationTitle;
        private String kbName;
        private String query;
        private List<Long> chunkIds;
        private List<Long> retrievedChunkIds;
        private Long latencyMs;
        private Integer tokenUsage;
        private LocalDateTime createdAt;
        private List<Map<String, Object>> chunkDetails;
        private List<Map<String, Object>> rerankScores;
        private String answerPreview;
        private Long retrievalMs;
        private Long ttftMs;
        private List<Map<String, Object>> toolCalls;

        public TraceItem(Long id, Long userId, Long conversationId, Long kbId, String conversationTitle,
                         String kbName, String query, List<Long> chunkIds, Long latencyMs, Integer tokenUsage,
                         LocalDateTime createdAt, List<Map<String, Object>> chunkDetails,
                         List<Map<String, Object>> rerankScores) {
            this.id = id;
            this.userId = userId;
            this.conversationId = conversationId;
            this.kbId = kbId;
            this.conversationTitle = conversationTitle;
            this.kbName = kbName;
            this.query = query;
            this.chunkIds = chunkIds;
            this.retrievedChunkIds = chunkIds;
            this.latencyMs = latencyMs;
            this.tokenUsage = tokenUsage;
            this.createdAt = createdAt;
            this.chunkDetails = chunkDetails;
            this.rerankScores = rerankScores;
        }
    }

    @GetMapping
    public ApiResponse<List<TraceItem>> list(@RequestParam(defaultValue = "20") int limit,
                                            @RequestParam(required = false) Long userId) {
        TenantContext.UserPrincipal principal = requirePrincipal();
        Long tenantId = principal.getTenantId();
        boolean manager = isTenantManager(principal);
        List<RagTrace> traces = traceService.listTraces(
                tenantId, manager ? null : principal.getUserId(), manager ? userId : null, limit);
        List<TraceItem> items = traces.stream().map(t -> toItem(t, tenantId)).toList();
        return ApiResponse.ok(items);
    }

    @GetMapping("/{id}")
    public ApiResponse<TraceItem> detail(@PathVariable Long id) {
        TenantContext.UserPrincipal principal = requirePrincipal();
        Long tenantId = principal.getTenantId();
        boolean manager = isTenantManager(principal);
        RagTrace trace = traceService.getTrace(id, tenantId, manager ? null : principal.getUserId());
        if (trace == null) {
            throw new BizException(404, "Trace 不存在或无权限");
        }
        return ApiResponse.ok(toItem(trace, tenantId));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable Long id) {
        TenantContext.UserPrincipal principal = requirePrincipal();
        int deleted = traceService.deleteTrace(id, principal.getTenantId(),
                principal.getUserId(), isTenantManager(principal));
        if (deleted == 0) {
            throw new BizException(404, "Trace 不存在或无权限");
        }
        writeTraceAudit(principal, deleted);
        return ApiResponse.ok(Map.of("deleted", deleted));
    }

    @DeleteMapping
    public ApiResponse<Map<String, Object>> clearAll(
            @RequestParam(required = false, defaultValue = "false") boolean allTenant) {
        TenantContext.UserPrincipal principal = requirePrincipal();
        boolean effectiveAll = isTenantManager(principal) && allTenant;
        int deleted = traceService.clearTraces(principal.getTenantId(), principal.getUserId(), effectiveAll);
        writeTraceAudit(principal, deleted);
        return ApiResponse.ok(Map.of("deleted", deleted, "allTenant", effectiveAll));
    }

    private void writeTraceAudit(TenantContext.UserPrincipal principal, int deleted) {
        if (auditService != null) {
            auditService.logAs(principal.getTenantId(), principal.getUserId(), principal.getUsername(),
                    "TRACE_DELETE", "TRACE", deleted, "删除链路记录");
        }
    }

    private TenantContext.UserPrincipal requirePrincipal() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null) throw new BizException(401, "未登录");
        return principal;
    }

    private boolean isTenantManager(TenantContext.UserPrincipal p) {
        return p.isTenantManager() || "admin".equalsIgnoreCase(p.getRole())
                || "OWNER".equals(p.getTenantRole()) || "ADMIN".equals(p.getTenantRole());
    }

    private TraceItem toItem(RagTrace t, Long tenantId) {
        List<Long> chunkIds = parseChunkIds(t.getRetrievedChunkIds());
        List<Map<String, Object>> chunkDetails = loadChunkDetails(tenantId, chunkIds);
        List<Map<String, Object>> scores = parseMapList(t.getRerankScores());
        TraceItem item = new TraceItem(
                t.getId(),
                t.getUserId(),
                t.getConversationId(),
                t.getKbId(),
                resolveConversationTitle(tenantId, t.getConversationId()),
                t.getKbName() != null ? t.getKbName() : resolveKbName(tenantId, t.getKbId()),
                t.getQuery(),
                chunkIds,
                t.getLatencyMs(),
                t.getTokenUsage(),
                t.getCreatedAt(),
                chunkDetails,
                scores
        );
        item.setAnswerPreview(t.getAnswerPreview());
        item.setRetrievalMs(t.getRetrievalMs());
        item.setTtftMs(t.getTtftMs());
        item.setToolCalls(parseMapList(t.getToolCallsJson()));
        return item;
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
