package com.ragagent.kb;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.rag.HybridSearchService;
import com.ragagent.rag.RerankService;
import com.ragagent.security.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping({"/api/kb", "/api/kbs"})
@RequiredArgsConstructor
public class KnowledgeBaseController {

    private final KnowledgeBaseMapper kbMapper;
    private final KbDocumentMapper docMapper;
    private final DocumentIngestService ingestService;
    private final DocumentParserService parserService;
    private final HybridSearchService hybridSearchService;
    private final RerankService rerankService;
    private final JdbcTemplate jdbcTemplate;
    private final com.ragagent.observability.AuditService auditService;

    @Data
    public static class CreateKbReq {
        @NotBlank(message = "知识库名称不能为空")
        private String name;
        private String description;
        /** 分块大小（字符），可选，默认 500（M-4 高级配置） */
        private Integer chunkSize;
        /** 分块重叠（字符），可选，默认 80 */
        private Integer chunkOverlap;
    }

    @Data
    public static class UpdateKbReq {
        private String name;
        private String description;
        private Integer chunkSize;
        private Integer chunkOverlap;
    }

    @Data
    public static class RenameDocReq {
        @NotBlank(message = "文档名称不能为空")
        private String fileName;
    }

    /** 分块配置规范化：size 200~2000，overlap 0~size/2 */
    private int[] normalizeChunkConfig(Integer chunkSize, Integer chunkOverlap, int defSize, int defOverlap) {
        int size = chunkSize != null ? Math.min(Math.max(chunkSize, 200), 2000) : defSize;
        int overlap = chunkOverlap != null ? Math.max(chunkOverlap, 0) : defOverlap;
        overlap = Math.min(overlap, size / 2);
        return new int[]{size, overlap};
    }

    @PostMapping
    public ApiResponse<KnowledgeBase> create(@Valid @RequestBody CreateKbReq req) {
        Long tenantId = TenantContext.getTenantId();
        String name = req.getName().trim();
        // 知识库名称租户内唯一（P1-2）：与文档重名 409 的策略保持一致，避免同名库导致检索选错库
        Long sameNameCount = kbMapper.selectCount(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getTenantId, tenantId)
                .apply("LOWER(name) = LOWER({0})", name));
        if (sameNameCount != null && sameNameCount > 0) {
            throw new BizException(409, "已存在同名知识库「" + name + "」，请更换名称");
        }
        int[] cfg = normalizeChunkConfig(req.getChunkSize(), req.getChunkOverlap(), 500, 80);
        KnowledgeBase kb = new KnowledgeBase();
        kb.setTenantId(tenantId);
        kb.setOwnerId(TenantContext.getUserId());
        kb.setName(name);
        kb.setDescription(req.getDescription());
        kb.setChunkSize(cfg[0]);
        kb.setChunkOverlap(cfg[1]);
        kb.setCreatedAt(java.time.LocalDateTime.now());
        kbMapper.insert(kb);
        return ApiResponse.ok(kb);
    }

    @GetMapping
    public ApiResponse<List<KnowledgeBase>> list() {
        List<KnowledgeBase> list = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getTenantId, TenantContext.getTenantId())
                .orderByDesc(KnowledgeBase::getId));
        // 附带每个知识库的文档数量（前端 KPI 与空库引导用）
        if (!list.isEmpty()) {
            List<Long> kbIds = list.stream().map(KnowledgeBase::getId).toList();
            String placeholders = String.join(",", java.util.Collections.nCopies(kbIds.size(), "?"));
            Map<Long, Long> counts = new java.util.HashMap<>();
            jdbcTemplate.query(
                    "SELECT kb_id, COUNT(*) AS cnt FROM kb_document WHERE kb_id IN (" + placeholders + ") GROUP BY kb_id",
                    rs -> {
                        counts.put(rs.getLong("kb_id"), rs.getLong("cnt"));
                    },
                    kbIds.toArray());
            list.forEach(kb -> kb.setDocumentCount(counts.getOrDefault(kb.getId(), 0L)));
        }
        return ApiResponse.ok(list);
    }

    /** 知识库重命名 / 描述 / 分块配置（M-8、M-4） */
    @PatchMapping("/{kbId}")
    public ApiResponse<KnowledgeBase> updateKb(@PathVariable Long kbId,
                                               @RequestBody UpdateKbReq req) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        if (req.getName() != null && !req.getName().isBlank()) {
            String newName = req.getName().trim();
            if (!newName.equals(kb.getName())) {
                Long sameNameCount = kbMapper.selectCount(new LambdaQueryWrapper<KnowledgeBase>()
                        .eq(KnowledgeBase::getTenantId, tenantId)
                        .ne(KnowledgeBase::getId, kbId)
                        .apply("LOWER(name) = LOWER({0})", newName));
                if (sameNameCount != null && sameNameCount > 0) {
                    throw new BizException(409, "已存在同名知识库「" + newName + "」，请更换名称");
                }
            }
            kb.setName(newName);
        }
        if (req.getDescription() != null) {
            kb.setDescription(req.getDescription());
        }
        int[] cfg = normalizeChunkConfig(req.getChunkSize(), req.getChunkOverlap(),
                kb.getChunkSize() != null ? kb.getChunkSize() : 500,
                kb.getChunkOverlap() != null ? kb.getChunkOverlap() : 80);
        kb.setChunkSize(cfg[0]);
        kb.setChunkOverlap(cfg[1]);
        kbMapper.updateById(kb);
        return ApiResponse.ok(kb);
    }

    @PostMapping("/{kbId}/documents")
    public ApiResponse<KbDocument> upload(@PathVariable Long kbId,
                                          @RequestParam("file") MultipartFile file) throws IOException {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        if (file == null || file.isEmpty()) {
            throw new BizException(400, "上传文件不能为空");
        }
        if (file.getSize() > 10 * 1024 * 1024) {
            throw new BizException(400, "单文件大小不能超过 10MB");
        }
        String originalName = file.getOriginalFilename() != null ? file.getOriginalFilename() : "untitled.txt";
        String ext = originalName.contains(".") ? originalName.substring(originalName.lastIndexOf(".") + 1).toLowerCase() : "txt";
        // 前置格式白名单校验：不支持的格式直接 400，而不是先入库再异步 FAILED
        switch (ext) {
            case "pdf", "docx", "txt", "md", "csv", "json" -> { }
            default -> throw new BizException(400, "不支持的文件格式: ." + ext + "（支持 pdf, docx, txt, md, csv, json）");
        }
        byte[] fileBytes = file.getBytes();

        // 同名文档校验（M-5）：重复分片会污染检索结果
        Long sameNameCount = docMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .eq(KbDocument::getFileName, originalName));
        if (sameNameCount != null && sameNameCount > 0) {
            throw new BizException(409, "知识库中已存在同名文档「" + originalName + "」，请先删除旧文档或重命名后再上传");
        }

        KbDocument doc = new KbDocument();
        doc.setKbId(kbId);
        doc.setTenantId(tenantId);
        doc.setFileName(originalName);
        doc.setFileType(originalName.contains(".") ? originalName.substring(originalName.lastIndexOf(".") + 1) : "txt");
        doc.setStatus("PENDING");
        doc.setChunkCount(0);
        doc.setCreatedAt(java.time.LocalDateTime.now());
        doc.setFileContent(fileBytes);
        docMapper.insert(doc);

        // 使用知识库的分块配置（M-4）
        int chunkSize = kb.getChunkSize() != null ? kb.getChunkSize() : 500;
        int chunkOverlap = kb.getChunkOverlap() != null ? kb.getChunkOverlap() : 80;
        ingestService.ingestAsync(doc.getId(), kbId, tenantId, fileBytes, originalName, chunkSize, chunkOverlap);
        return ApiResponse.ok(doc);
    }

    /** 文档重命名（M-8） */
    @PatchMapping("/{kbId}/documents/{docId}")
    public ApiResponse<KbDocument> renameDocument(@PathVariable Long kbId,
                                                  @PathVariable Long docId,
                                                  @Valid @RequestBody RenameDocReq req) {
        Long tenantId = TenantContext.getTenantId();
        KbDocument doc = docMapper.selectOne(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getId, docId)
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        if (doc == null) {
            throw new BizException(404, "文档不存在或无权限");
        }
        String newName = req.getFileName().trim();
        if (!newName.equals(doc.getFileName())) {
            Long sameNameCount = docMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                    .eq(KbDocument::getKbId, kbId)
                    .eq(KbDocument::getTenantId, tenantId)
                    .eq(KbDocument::getFileName, newName));
            if (sameNameCount != null && sameNameCount > 0) {
                throw new BizException(409, "知识库中已存在同名文档「" + newName + "」");
            }
        }
        KbDocument update = new KbDocument();
        update.setId(docId);
        update.setFileName(newName);
        docMapper.updateById(update);
        doc.setFileName(newName);
        return ApiResponse.ok(doc);
    }

    /** 失败重试 / 重建索引（缺失功能 M-6）：重新解析、切片、向量化 */
    @PostMapping("/{kbId}/documents/{docId}/reindex")
    public ApiResponse<KbDocument> reindexDocument(@PathVariable Long kbId,
                                                   @PathVariable Long docId) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        KbDocument doc = docMapper.selectOne(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getId, docId)
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        if (doc == null) {
            throw new BizException(404, "文档不存在或无权限");
        }
        KbDocument update = new KbDocument();
        update.setId(docId);
        update.setStatus("PENDING");
        update.setErrorMessage(null);
        docMapper.updateById(update);

        int chunkSize = kb.getChunkSize() != null ? kb.getChunkSize() : 500;
        int chunkOverlap = kb.getChunkOverlap() != null ? kb.getChunkOverlap() : 80;
        ingestService.reindexAsync(docId, kbId, tenantId, doc.getFileName(), chunkSize, chunkOverlap);
        doc.setStatus("PENDING");
        doc.setErrorMessage(null);
        return ApiResponse.ok(doc);
    }

    /** 取消处理中的文档（长任务可取消，配套前端取消按钮） */
    @PostMapping("/{kbId}/documents/{docId}/cancel")
    public ApiResponse<KbDocument> cancelDocument(@PathVariable Long kbId,
                                                  @PathVariable Long docId) {
        Long tenantId = TenantContext.getTenantId();
        KbDocument doc = docMapper.selectOne(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getId, docId)
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        if (doc == null) {
            throw new BizException(404, "文档不存在或无权限");
        }
        ingestService.cancelIngest(docId);
        // 立即置为已取消；向量化线程在下一批次检查到标记后停止并保持该状态
        KbDocument update = new KbDocument();
        update.setId(docId);
        update.setStatus("FAILED");
        update.setErrorMessage("处理已取消（用户手动取消）");
        docMapper.updateById(update);
        doc.setStatus("FAILED");
        doc.setErrorMessage("处理已取消（用户手动取消）");
        return ApiResponse.ok(doc);
    }

    @Data
    public static class BatchDeleteDocsReq {
        private List<Long> docIds;
    }

    /** 批量删除文档（运维治理）：一次请求清理多个文档及其分块 */
    @PostMapping("/{kbId}/documents/batch-delete")
    public ApiResponse<Map<String, Object>> batchDeleteDocuments(@PathVariable Long kbId,
                                                                 @RequestBody BatchDeleteDocsReq req) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        if (req == null || req.getDocIds() == null || req.getDocIds().isEmpty()) {
            throw new BizException(400, "请选择要删除的文档");
        }
        List<Long> docIds = req.getDocIds().stream().filter(java.util.Objects::nonNull).distinct().toList();
        if (docIds.isEmpty()) {
            throw new BizException(400, "请选择要删除的文档");
        }
        Long owned = docMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .in(KbDocument::getId, docIds));
        if (owned == null || owned != docIds.size()) {
            throw new BizException(403, "包含不存在或无权删除的文档");
        }
        String placeholders = String.join(",", java.util.Collections.nCopies(docIds.size(), "?"));
        Object[] chunkArgs = new Object[docIds.size() + 2];
        chunkArgs[0] = kbId;
        chunkArgs[1] = tenantId;
        for (int i = 0; i < docIds.size(); i++) {
            chunkArgs[2 + i] = docIds.get(i);
        }
        jdbcTemplate.update("DELETE FROM kb_chunk WHERE kb_id = ? AND tenant_id = ? AND doc_id IN (" + placeholders + ")",
                chunkArgs);
        docMapper.delete(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .in(KbDocument::getId, docIds));
        auditService.log("DOC_BATCH_DELETE", "KB_DOCUMENT", kbId,
                "在知识库「" + kb.getName() + "」批量删除 " + docIds.size() + " 份文档");
        return ApiResponse.ok(Map.of("deleted", docIds.size()));
    }

    @Data
    public static class SearchDebugReq {
        @NotBlank(message = "查询内容不能为空")
        private String query;
        private Integer topK = 5;
        /** 相关性阈值，可选；不传时使用服务端生效配置（P1-3） */
        private Double minScore;
        /** 向量余弦权重 0~1，可选；不传时默认 0.5，词法权重为 1-该值 */
        private Double vectorWeight;
    }

    @Data
    @AllArgsConstructor
    public static class SearchDebugResp {
        private String query;
        private long latencyMs;
        private List<RerankService.RerankResult> chunks;
        /** 本次生效的相关性阈值 */
        private double minScore;
        /** 本次生效的向量权重与词法权重 */
        private double vectorWeight;
        private double lexicalWeight;
        /** 达到阈值的命中数量（与聊天页过滤口径一致） */
        private long hitCount;
        /** 生效配置回显：嵌入模型 / 维度 / 重排模式 */
        private String embeddingModel;
        private int embeddingDimension;
        private String rerankMode;
    }

    /** 相关性阈值：与 ChatController 使用同一份配置，保证调试页与聊天页判定一致 */
    @org.springframework.beans.factory.annotation.Value("${rag.retrieval.min-score:0.2}")
    private double minRelevanceScore;

    @Data
    @AllArgsConstructor
    public static class ChunkPreview {
        private Long id;
        private Long docId;
        private Integer chunkIndex;
        private String content;
    }

    @PostMapping("/{kbId}/search-debug")
    public ApiResponse<SearchDebugResp> searchDebug(
            @PathVariable Long kbId,
            @Valid @RequestBody SearchDebugReq req) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        long start = System.currentTimeMillis();
        int k = req.getTopK() != null ? Math.min(Math.max(req.getTopK(), 1), 20) : 5;
        double scoreThreshold = req.getMinScore() != null
                ? Math.max(0.0, Math.min(1.0, req.getMinScore()))
                : minRelevanceScore;
        double vectorWeight = req.getVectorWeight() != null
                ? Math.max(0.0, Math.min(1.0, req.getVectorWeight()))
                : 0.5;
        List<HybridSearchService.RetrievedChunk> candidates = hybridSearchService.search(kbId, tenantId, req.getQuery(), k * 2);
        List<RerankService.RerankResult> reranked = rerankService.rerank(req.getQuery(), candidates, k, vectorWeight);
        // 与聊天页同口径标记低相关分块，调试页可直观看到「真实过滤逻辑」（P1-3）
        reranked.forEach(r -> r.setBelowThreshold(r.getRerankScore() < scoreThreshold));
        long hitCount = reranked.stream().filter(r -> !Boolean.TRUE.equals(r.getBelowThreshold())).count();
        long latencyMs = System.currentTimeMillis() - start;
        return ApiResponse.ok(new SearchDebugResp(
                req.getQuery(), latencyMs, reranked,
                scoreThreshold, vectorWeight, 1.0 - vectorWeight, hitCount,
                hybridSearchService.getEmbeddingModelName(),
                hybridSearchService.getEmbeddingDimension(),
                rerankService.isExternalRerankEnabled() ? "external" : "lexical"));
    }

    @GetMapping("/{kbId}/documents/{docId}/chunks")
    public ApiResponse<List<ChunkPreview>> listDocumentChunks(
            @PathVariable Long kbId,
            @PathVariable Long docId) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        List<ChunkPreview> chunks = jdbcTemplate.query(
                "SELECT id, doc_id, chunk_index, content FROM kb_chunk WHERE kb_id = ? AND doc_id = ? AND tenant_id = ? ORDER BY chunk_index ASC",
                (rs, rowNum) -> new ChunkPreview(
                        rs.getLong("id"),
                        rs.getLong("doc_id"),
                        rs.getInt("chunk_index"),
                        rs.getString("content")
                ),
                kbId, docId, tenantId
        );
        return ApiResponse.ok(chunks);
    }

    @GetMapping("/{kbId}/documents")
    public ApiResponse<List<KbDocument>> listDocuments(@PathVariable Long kbId) {
        List<KbDocument> docs = docMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, TenantContext.getTenantId())
                .orderByDesc(KbDocument::getId));
        return ApiResponse.ok(docs);
    }

    @DeleteMapping("/{kbId}")
    public ApiResponse<Void> deleteKb(@PathVariable Long kbId) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        jdbcTemplate.update("DELETE FROM kb_chunk WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId);
        docMapper.delete(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        kbMapper.delete(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        auditService.log("KB_DELETE", "KNOWLEDGE_BASE", kbId, "删除知识库「" + kb.getName() + "」");
        return ApiResponse.ok(null);
    }

    @DeleteMapping("/{kbId}/documents/{docId}")
    public ApiResponse<Void> deleteDocument(@PathVariable Long kbId, @PathVariable Long docId) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        KbDocument doc = docMapper.selectOne(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getId, docId)
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        if (doc == null) {
            throw new BizException(404, "文档不存在或无权限");
        }
        jdbcTemplate.update("DELETE FROM kb_chunk WHERE kb_id = ? AND doc_id = ? AND tenant_id = ?", kbId, docId, tenantId);
        docMapper.delete(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getId, docId)
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        return ApiResponse.ok(null);
    }
}
