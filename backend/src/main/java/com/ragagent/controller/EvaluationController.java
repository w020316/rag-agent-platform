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
            org.springframework.jdbc.core.simple.SimpleJdbcInsert insert = new org.springframework.jdbc.core.simple.SimpleJdbcInsert(jdbcTemplate)
                    .withTableName("rag_eval")
                    .usingGeneratedKeyColumns("id");
            Map<String, Object> params = new java.util.HashMap<>();
            params.put("tenant_id", tenantId);
            params.put("user_id", userId);
            params.put("kb_id", req.getKbId());
            params.put("query", req.getQuery());
            params.put("top_k", req.getTopK() != null ? req.getTopK() : 5);
            params.put("annotations", annotationsJson);
            params.put("precision_k", req.getPrecisionK());
            params.put("mrr", req.getMrr());
            params.put("created_at", new Timestamp(System.currentTimeMillis()));
            Number id = insert.executeAndReturnKey(params);
            return ApiResponse.ok(new EvalItem(id.longValue(), req.getKbId(), req.getQuery(),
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

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        int deleted = jdbcTemplate.update("DELETE FROM rag_eval WHERE id = ? AND tenant_id = ?", id, TenantContext.getTenantId());
        if (deleted == 0) {
            throw new com.ragagent.common.BizException(404, "评估记录不存在或无权限");
        }
        return ApiResponse.ok(null);
    }
}
