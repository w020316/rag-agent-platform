package com.ragagent.controller;

import com.ragagent.common.ApiResponse;
import com.ragagent.security.TenantContext;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;

/**
 * 检索评估沉淀（缺失功能 M-10）：
 * 将相关性标注与 Precision@K、MRR 结果持久化，支持历史查看与导出。
 */
@RestController
@RequestMapping("/api/evaluations")
@RequiredArgsConstructor
public class EvaluationController {

    private final JdbcTemplate jdbcTemplate;
    private final com.ragagent.rag.HybridSearchService hybridSearchService;
    private final com.ragagent.rag.RerankService rerankService;
    private final com.ragagent.config.RuntimeConfigService runtimeConfig;
    private final com.fasterxml.jackson.databind.ObjectMapper objectMapper = new com.fasterxml.jackson.databind.ObjectMapper();

    @Data
    public static class SaveEvalReq {
        private Long kbId;
        private String query;
        private Integer topK;
        /** 标注结果：[{"chunkId":1,"relevant":true}, ...] */
        private List<Map<String, Object>> annotations;
        private Double precisionK;
        private Double mrr;
    }

    @Data
    @AllArgsConstructor
    public static class EvalItem {
        private Long id;
        private Long kbId;
        private String query;
        private Integer topK;
        private List<Map<String, Object>> annotations;
        private Double precisionK;
        private Double mrr;
        private String createdAt;
    }

    @PostMapping
    public ApiResponse<EvalItem> save(@RequestBody SaveEvalReq req) {
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        if (req.getQuery() == null || req.getQuery().isBlank()) {
            throw new com.ragagent.common.BizException(400, "评估 Query 不能为空");
        }
        try {
            com.fasterxml.jackson.databind.ObjectMapper om = new com.fasterxml.jackson.databind.ObjectMapper();
            String annotationsJson = req.getAnnotations() != null ? om.writeValueAsString(req.getAnnotations()) : null;
            // annotations 为 JSONB 列，需显式 ::jsonb 转型（varchar 直插 PG 会报 42804）
            Long id = jdbcTemplate.queryForObject(
                    "INSERT INTO rag_eval (tenant_id, user_id, kb_id, query, top_k, annotations, precision_k, mrr, created_at) "
                            + "VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?) RETURNING id",
                    Long.class,
                    tenantId, userId, req.getKbId(), req.getQuery(),
                    req.getTopK() != null ? req.getTopK() : 5,
                    annotationsJson, req.getPrecisionK(), req.getMrr(),
                    new Timestamp(System.currentTimeMillis()));
            return ApiResponse.ok(new EvalItem(id, req.getKbId(), req.getQuery(),
                    req.getTopK(), req.getAnnotations(), req.getPrecisionK(), req.getMrr(),
                    new Timestamp(System.currentTimeMillis()).toString()));
        } catch (com.ragagent.common.BizException e) {
            throw e;
        } catch (Exception e) {
            throw new com.ragagent.common.BizException(500, "保存评估记录失败: " + e.getMessage());
        }
    }

    @GetMapping
    public ApiResponse<List<EvalItem>> list() {
        Long tenantId = TenantContext.getTenantId();
        com.fasterxml.jackson.databind.ObjectMapper om = new com.fasterxml.jackson.databind.ObjectMapper();
        List<EvalItem> items = jdbcTemplate.query(
                "SELECT id, kb_id, query, top_k, annotations, precision_k, mrr, created_at FROM rag_eval " +
                        "WHERE tenant_id = ? ORDER BY id DESC LIMIT 100",
                (rs, rowNum) -> {
                    List<Map<String, Object>> annotations = null;
                    String annJson = rs.getString("annotations");
                    if (annJson != null && !annJson.isBlank()) {
                        try {
                            annotations = om.readValue(annJson, new com.fasterxml.jackson.core.type.TypeReference<>() {});
                        } catch (Exception ignored) {
                        }
                    }
                    return new EvalItem(
                            rs.getLong("id"),
                            rs.getObject("kb_id") != null ? rs.getLong("kb_id") : null,
                            rs.getString("query"),
                            rs.getInt("top_k"),
                            annotations,
                            rs.getObject("precision_k") != null ? rs.getDouble("precision_k") : null,
                            rs.getObject("mrr") != null ? rs.getDouble("mrr") : null,
                            rs.getTimestamp("created_at") != null ? rs.getTimestamp("created_at").toString() : null);
                },
                tenantId);
        return ApiResponse.ok(items);
    }

    /** 复核/调整评估记录：支持修改标注与指标（D1 评估历史复核入口） */
    @PutMapping("/{id}")
    public ApiResponse<EvalItem> update(@PathVariable Long id, @RequestBody SaveEvalReq req) {
        Long tenantId = TenantContext.getTenantId();
        if (req == null) {
            throw new com.ragagent.common.BizException(400, "缺少评估内容");
        }
        List<Map<String, Object>> existing = jdbcTemplate.query(
                "SELECT id, kb_id, query, top_k, annotations, precision_k, mrr, created_at FROM rag_eval "
                        + "WHERE id = ? AND tenant_id = ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("kbId", rs.getObject("kb_id") != null ? rs.getLong("kb_id") : null);
                    m.put("query", rs.getString("query"));
                    m.put("topK", rs.getInt("top_k"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toString() : null);
                    String annJson = rs.getString("annotations");
                    if (annJson != null && !annJson.isBlank()) {
                        try {
                            m.put("annotations", objectMapper.readValue(annJson,
                                    new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {}));
                        } catch (Exception ignored) {
                        }
                    }
                    m.put("precisionK", rs.getObject("precision_k") != null ? rs.getDouble("precision_k") : null);
                    m.put("mrr", rs.getObject("mrr") != null ? rs.getDouble("mrr") : null);
                    return m;
                }, id, tenantId);
        if (existing.isEmpty()) {
            throw new com.ragagent.common.BizException(404, "评估记录不存在或无权限");
        }
        Map<String, Object> old = existing.get(0);
        String query = req.getQuery() != null ? req.getQuery().trim() : String.valueOf(old.get("query"));
        if (query.isBlank()) {
            throw new com.ragagent.common.BizException(400, "评估 Query 不能为空");
        }
        int topK = req.getTopK() != null ? Math.min(Math.max(req.getTopK(), 1), 20)
                : old.get("topK") != null ? ((Number) old.get("topK")).intValue() : 5;
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> annotations = req.getAnnotations() != null
                ? req.getAnnotations() : (List<Map<String, Object>>) old.get("annotations");
        Double precisionK = req.getPrecisionK() != null ? req.getPrecisionK() : null;
        if (precisionK == null && annotations != null) {
            long annotated = annotations.stream().filter(a -> a.get("relevant") != null).count();
            long relevant = annotations.stream().filter(a -> Boolean.TRUE.equals(a.get("relevant"))).count();
            precisionK = annotated > 0 ? Math.round((double) relevant / annotated * 10000.0) / 10000.0 : null;
        }
        Double mrr = req.getMrr() != null ? req.getMrr() : (Double) old.get("mrr");
        String annotationsJson;
        try {
            annotationsJson = annotations != null ? objectMapper.writeValueAsString(annotations) : null;
        } catch (Exception e) {
            throw new com.ragagent.common.BizException(400, "标注数据格式不正确");
        }
        jdbcTemplate.update(
                "UPDATE rag_eval SET query = ?, top_k = ?, annotations = ?::jsonb, precision_k = ?, mrr = ? "
                        + "WHERE id = ? AND tenant_id = ?",
                query, topK, annotationsJson, precisionK, mrr, id, tenantId);
        @SuppressWarnings("unchecked")
        Long kbId = old.get("kbId") != null ? ((Number) old.get("kbId")).longValue() : null;
        return ApiResponse.ok(new EvalItem(id, kbId, query, topK, annotations, precisionK, mrr,
                old.get("createdAt") != null ? String.valueOf(old.get("createdAt")) : null));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        int deleted = jdbcTemplate.update("DELETE FROM rag_eval WHERE id = ? AND tenant_id = ?", id, TenantContext.getTenantId());
        if (deleted == 0) {
            throw new com.ragagent.common.BizException(404, "评估记录不存在或无权限");
        }
        return ApiResponse.ok(null);
    }

    /* ---------------- 批量回归评测 ---------------- */

    @Data
    public static class BatchItemReq {
        private String query;
        /** 期望命中的分块 ID（人工标注的正确答案） */
        private List<Long> expectedChunkIds;
    }

    @Data
    public static class BatchRunReq {
        private String name;
        private Long kbId;
        private Integer topK;
        private List<BatchItemReq> items;
    }

    /** 批量回归：对问题集逐一执行检索，按期望分块计算 Precision@K / MRR 并保存批次 */
    @PostMapping("/batch")
    public ApiResponse<Map<String, Object>> runBatch(@RequestBody BatchRunReq req) {
        requireKb(req != null ? req.getKbId() : null);
        if (req.getItems() == null || req.getItems().isEmpty()) {
            throw new com.ragagent.common.BizException(400, "请提供至少一条评测问题");
        }
        if (req.getItems().size() > 50) {
            throw new com.ragagent.common.BizException(400, "单批次最多 50 条问题");
        }
        Long tenantId = TenantContext.getTenantId();
        Long userId = TenantContext.getUserId();
        int topK = req.getTopK() != null ? Math.min(Math.max(req.getTopK(), 1), 20) : 5;
        String name = req.getName() != null && !req.getName().isBlank()
                ? req.getName().trim() : "回归批次 " + java.time.LocalDateTime.now();
        Long batchId = jdbcTemplate.queryForObject(
                "INSERT INTO rag_eval_batch (tenant_id, user_id, kb_id, name, top_k, item_count) "
                        + "VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
                Long.class, tenantId, userId, req.getKbId(), name, topK, 0);

        double precisionSum = 0;
        double mrrSum = 0;
        // itemCount 为实际执行的题目数；assessed 仅统计有期望分块的题目（留空题不参与 Precision/MRR 均值）
        int itemCount = 0;
        int assessed = 0;
        java.util.Set<Long> staleExpected = new java.util.LinkedHashSet<>();
        for (BatchItemReq item : req.getItems()) {
            if (item == null || item.getQuery() == null || item.getQuery().isBlank()) {
                continue;
            }
            long start = System.currentTimeMillis();
            List<Long> hitIds = new java.util.ArrayList<>();
            try {
                var candidates = hybridSearchService.search(req.getKbId(), tenantId, item.getQuery(), topK * 2);
                if (!candidates.isEmpty()) {
                    var ranked = rerankService.rerank(item.getQuery(), candidates, topK);
                    hitIds = ranked.stream().map(com.ragagent.rag.RerankService.RerankResult::getChunkId).toList();
                }
            } catch (Exception ignored) {
                // 单题检索失败按未命中计入，保证批次可完成
            }
            long latency = System.currentTimeMillis() - start;
            java.util.Set<Long> expected = item.getExpectedChunkIds() == null
                    ? java.util.Set.of() : new java.util.HashSet<>(item.getExpectedChunkIds());
            // 期望分块 ID 可能因文档重建/删除而失效，执行前先核验并记录
            java.util.Set<Long> missingExpected = new java.util.HashSet<>(findMissingChunkIds(tenantId, expected));
            staleExpected.addAll(missingExpected);
            boolean assessedItem = !expected.isEmpty();
            long matched = hitIds.stream().filter(expected::contains).count();
            // P2-15：期望分块留空时不计算指标（显示 --），与单点评估口径一致
            Double precision = assessedItem ? (topK > 0 ? (double) matched / topK : 0.0) : null;
            Double mrr = null;
            if (assessedItem) {
                double mrrValue = 0;
                for (int i = 0; i < hitIds.size(); i++) {
                    if (expected.contains(hitIds.get(i))) {
                        mrrValue = 1.0 / (i + 1);
                        break;
                    }
                }
                mrr = mrrValue;
                precisionSum += precision;
                mrrSum += mrrValue;
                assessed++;
            }
            itemCount++;
            String expectedJson;
            String hitJson;
            try {
                expectedJson = objectMapper.writeValueAsString(item.getExpectedChunkIds() != null
                        ? item.getExpectedChunkIds() : List.of());
                hitJson = objectMapper.writeValueAsString(hitIds);
            } catch (Exception e) {
                expectedJson = "[]";
                hitJson = "[]";
            }
            jdbcTemplate.update(
                    "INSERT INTO rag_eval_batch_item (batch_id, query, expected_chunk_ids, hit_chunk_ids, "
                            + "precision_k, mrr, latency_ms) VALUES (?, ?, ?::jsonb, ?::jsonb, ?, ?, ?)",
                    new Object[]{batchId, item.getQuery().trim(), expectedJson, hitJson, precision, mrr, latency},
                    new int[]{java.sql.Types.BIGINT, java.sql.Types.VARCHAR, java.sql.Types.VARCHAR,
                            java.sql.Types.VARCHAR, java.sql.Types.DOUBLE, java.sql.Types.DOUBLE,
                            java.sql.Types.BIGINT});
        }
        Double avgPrecision = assessed > 0 ? precisionSum / assessed : null;
        Double avgMrr = assessed > 0 ? mrrSum / assessed : null;
        jdbcTemplate.update(
                "UPDATE rag_eval_batch SET item_count = ?, avg_precision = ?, avg_mrr = ? WHERE id = ?",
                new Object[]{itemCount, avgPrecision, avgMrr, batchId},
                new int[]{java.sql.Types.INTEGER, java.sql.Types.DOUBLE, java.sql.Types.DOUBLE,
                        java.sql.Types.BIGINT});
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("id", batchId);
        data.put("name", name);
        data.put("itemCount", itemCount);
        data.put("assessedCount", assessed);
        data.put("avgPrecision", avgPrecision);
        data.put("avgMrr", avgMrr);
        data.put("staleExpectedChunkIds", new java.util.ArrayList<>(staleExpected));
        data.put("staleExpectedCount", staleExpected.size());
        return ApiResponse.ok(data);
    }

    @GetMapping("/batches")
    public ApiResponse<List<Map<String, Object>>> batches() {
        List<Map<String, Object>> items = jdbcTemplate.query(
                "SELECT id, name, kb_id, top_k, item_count, avg_precision, avg_mrr, created_at "
                        + "FROM rag_eval_batch WHERE tenant_id = ? ORDER BY id DESC LIMIT 100",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("name", rs.getString("name"));
                    m.put("kbId", rs.getObject("kb_id") != null ? rs.getLong("kb_id") : null);
                    m.put("topK", rs.getInt("top_k"));
                    m.put("itemCount", rs.getInt("item_count"));
                    m.put("avgPrecision", rs.getObject("avg_precision") != null ? rs.getDouble("avg_precision") : null);
                    m.put("avgMrr", rs.getObject("avg_mrr") != null ? rs.getDouble("avg_mrr") : null);
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, TenantContext.getTenantId());
        return ApiResponse.ok(items);
    }

    @GetMapping("/batches/{id}")
    public ApiResponse<Map<String, Object>> batchDetail(@PathVariable Long id) {
        List<Map<String, Object>> batches = jdbcTemplate.query(
                "SELECT id, name, kb_id, top_k, item_count, avg_precision, avg_mrr, created_at "
                        + "FROM rag_eval_batch WHERE id = ? AND tenant_id = ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("name", rs.getString("name"));
                    m.put("kbId", rs.getObject("kb_id") != null ? rs.getLong("kb_id") : null);
                    m.put("topK", rs.getInt("top_k"));
                    m.put("itemCount", rs.getInt("item_count"));
                    m.put("avgPrecision", rs.getObject("avg_precision") != null ? rs.getDouble("avg_precision") : null);
                    m.put("avgMrr", rs.getObject("avg_mrr") != null ? rs.getDouble("avg_mrr") : null);
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, id, TenantContext.getTenantId());
        if (batches.isEmpty()) {
            throw new com.ragagent.common.BizException(404, "评测批次不存在");
        }
        Long tenantId = TenantContext.getTenantId();
        List<Map<String, Object>> items = jdbcTemplate.query(
                "SELECT id, query, expected_chunk_ids, hit_chunk_ids, precision_k, mrr, latency_ms "
                        + "FROM rag_eval_batch_item WHERE batch_id = ? ORDER BY id ASC",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("query", rs.getString("query"));
                    List<Long> expectedIds = parseLongArray(rs.getString("expected_chunk_ids"));
                    m.put("expectedChunkIds", expectedIds);
                    m.put("hitChunkIds", parseLongArray(rs.getString("hit_chunk_ids")));
                    List<Long> staleIds = findMissingChunkIds(tenantId, expectedIds);
                    m.put("staleExpectedChunkIds", staleIds);
                    m.put("stale", !staleIds.isEmpty());
                    m.put("precisionK", rs.getObject("precision_k") != null ? rs.getDouble("precision_k") : null);
                    m.put("mrr", rs.getObject("mrr") != null ? rs.getDouble("mrr") : null);
                    m.put("latencyMs", rs.getLong("latency_ms"));
                    return m;
                }, id);
        Map<String, Object> data = new java.util.LinkedHashMap<>(batches.get(0));
        data.put("items", items);
        return ApiResponse.ok(data);
    }

    private List<Long> parseLongArray(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new com.fasterxml.jackson.core.type.TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    @DeleteMapping("/batches/{id}")
    public ApiResponse<Void> deleteBatch(@PathVariable Long id) {
        int deleted = jdbcTemplate.update(
                "DELETE FROM rag_eval_batch WHERE id = ? AND tenant_id = ?", id, TenantContext.getTenantId());
        if (deleted == 0) {
            throw new com.ragagent.common.BizException(404, "评测批次不存在");
        }
        jdbcTemplate.update("DELETE FROM rag_eval_batch_item WHERE batch_id = ?", id);
        return ApiResponse.ok(null);
    }

    /** 两个批次效果对比（平均 Precision / MRR 差值） */
    @GetMapping("/batches/compare")
    public ApiResponse<Map<String, Object>> compareBatches(@RequestParam Long left, @RequestParam Long right) {
        Map<String, Object> l = batchSummary(left);
        Map<String, Object> r = batchSummary(right);
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("left", l);
        data.put("right", r);
        Object lp = l.get("avgPrecision");
        Object rp = r.get("avgPrecision");
        Object lm = l.get("avgMrr");
        Object rm = r.get("avgMrr");
        data.put("precisionDelta", (rp instanceof Number rn ? rn.doubleValue() : 0.0)
                - (lp instanceof Number ln ? ln.doubleValue() : 0.0));
        data.put("mrrDelta", (rm instanceof Number rn2 ? rn2.doubleValue() : 0.0)
                - (lm instanceof Number ln2 ? ln2.doubleValue() : 0.0));
        // 基线 = left，对比 = right；逐题给出命中变化，便于定位退化题目
        data.put("baselineId", left);
        data.put("compareId", right);
        data.put("items", compareItems(left, right));
        return ApiResponse.ok(data);
    }

    private List<Map<String, Object>> compareItems(Long baselineId, Long compareId) {
        java.util.LinkedHashMap<String, Map<String, Object>> leftMap = batchItemsByQuery(baselineId);
        java.util.LinkedHashMap<String, Map<String, Object>> rightMap = batchItemsByQuery(compareId);
        java.util.LinkedHashSet<String> queries = new java.util.LinkedHashSet<>();
        queries.addAll(leftMap.keySet());
        queries.addAll(rightMap.keySet());
        List<Map<String, Object>> diff = new java.util.ArrayList<>();
        for (String query : queries) {
            Map<String, Object> l = leftMap.get(query);
            Map<String, Object> r = rightMap.get(query);
            double lp = l != null && l.get("precisionK") instanceof Number n ? n.doubleValue() : 0.0;
            double rp = r != null && r.get("precisionK") instanceof Number n ? n.doubleValue() : 0.0;
            double lm = l != null && l.get("mrr") instanceof Number n ? n.doubleValue() : 0.0;
            double rm = r != null && r.get("mrr") instanceof Number n ? n.doubleValue() : 0.0;
            Double delta = r == null ? null : (l == null ? rp : rp - lp);
            String status;
            if (l == null) status = "added";
            else if (r == null) status = "removed";
            else if (delta != null && delta > 1e-9) status = "improved";
            else if (delta != null && delta < -1e-9) status = "regressed";
            else status = "same";
            Map<String, Object> row = new java.util.LinkedHashMap<>();
            row.put("query", query);
            row.put("status", status);
            row.put("baselinePrecision", l != null ? lp : null);
            row.put("comparePrecision", r != null ? rp : null);
            row.put("baselineMrr", l != null ? lm : null);
            row.put("compareMrr", r != null ? rm : null);
            row.put("precisionDelta", delta);
            row.put("mrrDelta", r == null ? null : (l == null ? rm : rm - lm));
            row.put("baselineHitChunkIds", l != null ? l.get("hitChunkIds") : List.of());
            row.put("compareHitChunkIds", r != null ? r.get("hitChunkIds") : List.of());
            diff.add(row);
        }
        return diff;
    }

    private java.util.LinkedHashMap<String, Map<String, Object>> batchItemsByQuery(Long batchId) {
        java.util.LinkedHashMap<String, Map<String, Object>> map = new java.util.LinkedHashMap<>();
        jdbcTemplate.query(
                "SELECT query, hit_chunk_ids, precision_k, mrr FROM rag_eval_batch_item WHERE batch_id = ? ORDER BY id ASC",
                rs -> {
                    Map<String, Object> row = new java.util.LinkedHashMap<>();
                    row.put("hitChunkIds", parseLongArray(rs.getString("hit_chunk_ids")));
                    row.put("precisionK", rs.getObject("precision_k") != null ? rs.getDouble("precision_k") : null);
                    row.put("mrr", rs.getObject("mrr") != null ? rs.getDouble("mrr") : null);
                    map.putIfAbsent(rs.getString("query"), row);
                }, batchId);
        return map;
    }

    private java.util.List<Long> findMissingChunkIds(Long tenantId, java.util.Collection<Long> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        String placeholders = String.join(",", java.util.Collections.nCopies(ids.size(), "?"));
        java.util.List<Object> args = new java.util.ArrayList<>();
        args.add(tenantId);
        args.addAll(ids);
        java.util.Set<Long> existing = new java.util.HashSet<>(jdbcTemplate.queryForList(
                "SELECT id FROM kb_chunk WHERE tenant_id = ? AND id IN (" + placeholders + ")",
                Long.class, args.toArray()));
        return ids.stream().filter(id -> !existing.contains(id)).toList();
    }

    private Map<String, Object> batchSummary(Long id) {
        List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT id, name, item_count, avg_precision, avg_mrr, created_at FROM rag_eval_batch "
                        + "WHERE id = ? AND tenant_id = ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("name", rs.getString("name"));
                    m.put("itemCount", rs.getInt("item_count"));
                    m.put("avgPrecision", rs.getObject("avg_precision") != null ? rs.getDouble("avg_precision") : 0.0);
                    m.put("avgMrr", rs.getObject("avg_mrr") != null ? rs.getDouble("avg_mrr") : 0.0);
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, id, TenantContext.getTenantId());
        if (rows.isEmpty()) {
            throw new com.ragagent.common.BizException(404, "评测批次不存在");
        }
        return rows.get(0);
    }

    private void requireKb(Long kbId) {
        if (kbId == null) {
            throw new com.ragagent.common.BizException(400, "请选择知识库");
        }
        Long count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM knowledge_base WHERE id = ? AND tenant_id = ?",
                Long.class, kbId, TenantContext.getTenantId());
        if (count == null || count == 0) {
            throw new com.ragagent.common.BizException(404, "知识库不存在或无权限");
        }
    }
}
