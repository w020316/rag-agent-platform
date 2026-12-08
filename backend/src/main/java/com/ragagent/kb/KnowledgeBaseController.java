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

    @Data
    public static class CreateKbReq {
        @NotBlank(message = "知识库名称不能为空")
        private String name;
        private String description;
    }

    @PostMapping
    public ApiResponse<KnowledgeBase> create(@Valid @RequestBody CreateKbReq req) {
        KnowledgeBase kb = new KnowledgeBase();
        kb.setTenantId(TenantContext.getTenantId());
        kb.setOwnerId(TenantContext.getUserId());
        kb.setName(req.getName());
        kb.setDescription(req.getDescription());
        kb.setCreatedAt(java.time.LocalDateTime.now());
        kbMapper.insert(kb);
        return ApiResponse.ok(kb);
    }

    @GetMapping
    public ApiResponse<List<KnowledgeBase>> list() {
        List<KnowledgeBase> list = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getTenantId, TenantContext.getTenantId())
                .orderByDesc(KnowledgeBase::getId));
        return ApiResponse.ok(list);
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
        docMapper.insert(doc);

        ingestService.ingestAsync(doc.getId(), kbId, tenantId, fileBytes, originalName);
        return ApiResponse.ok(doc);
    }

    @Data
    public static class SearchDebugReq {
        @NotBlank(message = "查询内容不能为空")
        private String query;
        private Integer topK = 5;
    }

    @Data
    @AllArgsConstructor
    public static class SearchDebugResp {
        private String query;
        private long latencyMs;
        private List<RerankService.RerankResult> chunks;
    }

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
        List<HybridSearchService.RetrievedChunk> candidates = hybridSearchService.search(kbId, tenantId, req.getQuery(), k * 2);
        List<RerankService.RerankResult> reranked = rerankService.rerank(req.getQuery(), candidates, k);
        long latencyMs = System.currentTimeMillis() - start;
        return ApiResponse.ok(new SearchDebugResp(req.getQuery(), latencyMs, reranked));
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
