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
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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
    private final com.ragagent.config.RuntimeConfigService runtimeConfig;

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

    /** 分块配置严格校验（P2-07：越界明确 400 而非静默截断）：size 200~2000，overlap 0~size/2 */
    private int[] normalizeChunkConfig(Integer chunkSize, Integer chunkOverlap, int defSize, int defOverlap) {
        if (chunkSize != null && (chunkSize < 200 || chunkSize > 2000)) {
            throw new BizException(400, "分块大小（chunkSize）需在 200~2000 之间");
        }
        int size = chunkSize != null ? chunkSize : defSize;
        int overlap = chunkOverlap != null ? chunkOverlap : Math.min(defOverlap, size / 2);
        if (overlap < 0 || overlap > size / 2) {
            throw new BizException(400, "分块重叠（chunkOverlap）需在 0~" + (size / 2) + " 之间（不超过分块大小的一半）");
        }
        return new int[]{size, overlap};
    }

    private static void validateDisplayName(String name, String label) {
        if (name == null || name.isBlank()) {
            throw new BizException(400, label + "不能为空");
        }
        if (name.length() > 128) {
            throw new BizException(400, label + "不能超过 128 个字符");
        }
        if (name.contains("<") || name.contains(">")) {
            throw new BizException(400, label + "不能包含 < 或 > 尖括号");
        }
        if (name.chars().anyMatch(Character::isISOControl)) {
            throw new BizException(400, label + "不能包含换行或控制字符");
        }
    }

    /** 清理浏览器可能携带的本地路径与控制字符，返回纯文件名 */
    private static String cleanUploadFileName(String raw) {
        String s = raw == null ? "" : raw.replace('\\', '/');
        int slash = s.lastIndexOf('/');
        if (slash >= 0) s = s.substring(slash + 1);
        s = s.trim();
        validateFileName(s);
        return s;
    }

    private static void validateFileName(String name) {
        if (name == null || name.isBlank()) {
            throw new BizException(400, "文档名称不能为空");
        }
        if (name.length() > 255) {
            throw new BizException(400, "文档名称不能超过 255 个字符");
        }
        if (name.contains("<") || name.contains(">")) {
            throw new BizException(400, "文档名称不能包含 < 或 > 尖括号");
        }
        if (name.chars().anyMatch(Character::isISOControl)) {
            throw new BizException(400, "文档名称不能包含换行或控制字符");
        }
    }

    @PostMapping
    public ApiResponse<KnowledgeBase> create(@Valid @RequestBody CreateKbReq req) {
        Long tenantId = TenantContext.getTenantId();
        validateDisplayName(req.getName(), "知识库名称");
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
        auditService.log("KB_CREATE", "KNOWLEDGE_BASE", kb.getId(),
                "创建知识库「" + kb.getName() + "」（chunkSize=" + kb.getChunkSize() + "）");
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
            validateDisplayName(req.getName(), "知识库名称");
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
        auditService.log("KB_UPDATE", "KNOWLEDGE_BASE", kb.getId(),
                "更新知识库「" + kb.getName() + "」配置（chunkSize=" + kb.getChunkSize() + "）");
        return ApiResponse.ok(kb);
    }

    @PostMapping("/{kbId}/documents")
    public ApiResponse<KbDocument> upload(@PathVariable Long kbId,
                                          @RequestParam("file") MultipartFile file,
                                          @RequestParam(defaultValue = "false") boolean overwrite) throws IOException {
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
        String originalName = cleanUploadFileName(file.getOriginalFilename());
        String ext = originalName.contains(".") ? originalName.substring(originalName.lastIndexOf(".") + 1).toLowerCase() : "txt";
        // 前置格式白名单校验：不支持的格式直接 400，而不是先入库再异步 FAILED
        switch (ext) {
            case "pdf", "docx", "txt", "md", "csv", "json" -> { }
            default -> throw new BizException(400, "不支持的文件格式: ." + ext + "（支持 pdf, docx, txt, md, csv, json）");
        }
        byte[] fileBytes = file.getBytes();

        // 同名文档：默认 409；overwrite=true 时覆盖为新版本（版本号递增，旧分块清理后重建）
        KbDocument existing = docMapper.selectOne(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .eq(KbDocument::getFileName, originalName)
                .last("LIMIT 1"));
        if (existing != null) {
            if (!overwrite) {
                throw new BizException(409, "知识库中已存在同名文档「" + originalName + "」，请先删除旧文档、重命名后上传，或选择覆盖更新");
            }
            KbDocument overwritten = overwriteDocument(existing, kbId, tenantId, fileBytes, ext, kb);
            auditService.log("DOC_UPLOAD", "DOCUMENT", existing.getId(),
                    "覆盖上传文档「" + originalName + "」（知识库：" + kb.getName() + "）");
            return ApiResponse.ok(overwritten);
        }

        KbDocument doc = new KbDocument();
        doc.setKbId(kbId);
        doc.setTenantId(tenantId);
        doc.setFileName(originalName);
        doc.setFileType(originalName.contains(".") ? originalName.substring(originalName.lastIndexOf(".") + 1) : "txt");
        doc.setStatus("PENDING");
        doc.setChunkCount(0);
        doc.setTotalChunks(0);
        doc.setVersion(1);
        doc.setCreatedAt(java.time.LocalDateTime.now());
        doc.setUpdatedAt(java.time.LocalDateTime.now());
        doc.setFileContent(fileBytes);
        docMapper.insert(doc);

        // 使用知识库的分块配置（M-4）
        int chunkSize = kb.getChunkSize() != null ? kb.getChunkSize() : 500;
        int chunkOverlap = kb.getChunkOverlap() != null ? kb.getChunkOverlap() : 80;
        ingestService.ingestAsync(doc.getId(), kbId, tenantId, fileBytes, originalName, chunkSize, chunkOverlap);
        auditService.log("DOC_UPLOAD", "DOCUMENT", doc.getId(),
                "上传文档「" + originalName + "」（知识库：" + kb.getName() + "）");
        return ApiResponse.ok(doc);
    }

    /** 覆盖更新：保留文档 ID 与文件名，版本 +1，清理旧分块后重建索引 */
    private KbDocument overwriteDocument(KbDocument existing, Long kbId, Long tenantId,
                                         byte[] fileBytes, String ext, KnowledgeBase kb) {
        jdbcTemplate.update(
                "UPDATE kb_document SET file_content = ?, file_type = ?, status = 'PENDING', chunk_count = 0, "
                        + "total_chunks = 0, error_message = NULL, version = version + 1, updated_at = NOW() WHERE id = ?",
                fileBytes, ext, existing.getId());
        int chunkSize = kb.getChunkSize() != null ? kb.getChunkSize() : 500;
        int chunkOverlap = kb.getChunkOverlap() != null ? kb.getChunkOverlap() : 80;
        ingestService.ingestAsync(existing.getId(), kbId, tenantId, fileBytes, existing.getFileName(), chunkSize, chunkOverlap);
        KbDocument updated = docMapper.selectById(existing.getId());
        if (updated != null) {
            updated.setStatus("PENDING");
            updated.setChunkCount(0);
            updated.setTotalChunks(0);
        }
        return updated != null ? updated : existing;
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
        validateFileName(newName);
        if (newName.contains("/") || newName.contains("\\") || newName.contains("..")) {
            throw new BizException(400, "文档名称不能包含路径字符（/、\\、..）");
        }
        String renameExt = newName.contains(".") ? newName.substring(newName.lastIndexOf(".") + 1).toLowerCase() : "";
        if (renameExt.isEmpty() || !List.of("pdf", "docx", "txt", "md", "csv", "json").contains(renameExt)) {
            throw new BizException(400, "文档名称需保留支持的文件扩展名（pdf/docx/txt/md/csv/json）");
        }
        String oldName = doc.getFileName() != null ? doc.getFileName() : "";
        String oldExt = oldName.contains(".") ? oldName.substring(oldName.lastIndexOf(".") + 1).toLowerCase() : "";
        if (!oldExt.isEmpty() && !oldExt.equals(renameExt)) {
            throw new BizException(400, "修改文件名时不能更改文件扩展名（应保持 ." + oldExt + "）");
        }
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
        auditService.log("DOC_RENAME", "DOCUMENT", docId,
                "重命名文档「" + oldName + "」为「" + newName + "」");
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
            // 跨租户/不存在资源统一 404，不暴露「存在但无权」的差异（防资源枚举）
            throw new BizException(404, "包含不存在或不属于当前租户的文档");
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
    public static class BatchMoveReq {
        private List<Long> docIds;
        private Long targetKbId;
    }

    /** 批量移动文档到另一个知识库（分块同步迁移，向量无需重建） */
    @PostMapping("/{kbId}/documents/batch-move")
    public ApiResponse<Map<String, Object>> batchMoveDocuments(@PathVariable Long kbId,
                                                               @RequestBody BatchMoveReq req) {
        Long tenantId = TenantContext.getTenantId();
        resolveKb(kbId, tenantId);
        if (req == null || req.getTargetKbId() == null) {
            throw new BizException(400, "请选择目标知识库");
        }
        if (req.getTargetKbId().equals(kbId)) {
            throw new BizException(400, "目标知识库与当前知识库相同");
        }
        resolveKb(req.getTargetKbId(), tenantId);
        List<Long> docIds = req.getDocIds() == null ? List.of()
                : req.getDocIds().stream().filter(java.util.Objects::nonNull).distinct().toList();
        if (docIds.isEmpty()) {
            throw new BizException(400, "请选择要移动的文档");
        }
        Long owned = docMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .in(KbDocument::getId, docIds));
        if (owned == null || owned != docIds.size()) {
            // 跨租户/不存在资源统一 404，不暴露「存在但无权」的差异（防资源枚举）
            throw new BizException(404, "包含不存在或不属于当前租户的文档");
        }
        String placeholders = String.join(",", java.util.Collections.nCopies(docIds.size(), "?"));
        Object[] args = new Object[docIds.size() + 1];
        args[0] = req.getTargetKbId();
        for (int i = 0; i < docIds.size(); i++) {
            args[i + 1] = docIds.get(i);
        }
        Object[] scopedArgs = new Object[args.length + 1];
        System.arraycopy(args, 0, scopedArgs, 0, args.length);
        scopedArgs[args.length] = tenantId;
        jdbcTemplate.update("UPDATE kb_document SET kb_id = ? WHERE id IN (" + placeholders + ") AND tenant_id = ?", scopedArgs);
        jdbcTemplate.update("UPDATE kb_chunk SET kb_id = ? WHERE doc_id IN (" + placeholders + ") AND tenant_id = ?", scopedArgs);
        return ApiResponse.ok(Map.of("moved", docIds.size()));
    }

    @Data
    public static class BatchDocsReq {
        private List<Long> docIds;
    }

    /** 批量重建索引：按当前知识库分块参数重新解析、切片、向量化 */
    @PostMapping("/{kbId}/documents/batch-reindex")
    public ApiResponse<Map<String, Object>> batchReindex(@PathVariable Long kbId,
                                                         @RequestBody BatchDocsReq req) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = resolveKb(kbId, tenantId);
        List<Long> docIds = req == null || req.getDocIds() == null ? List.of()
                : req.getDocIds().stream().filter(java.util.Objects::nonNull).distinct().toList();
        if (docIds.isEmpty()) {
            throw new BizException(400, "请选择要重建索引的文档");
        }
        List<KbDocument> docs = docMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .in(KbDocument::getId, docIds));
        int chunkSize = kb.getChunkSize() != null ? kb.getChunkSize() : 500;
        int chunkOverlap = kb.getChunkOverlap() != null ? kb.getChunkOverlap() : 80;
        for (KbDocument doc : docs) {
            KbDocument update = new KbDocument();
            update.setId(doc.getId());
            update.setStatus("PENDING");
            update.setErrorMessage(null);
            update.setChunkCount(0);
            update.setUpdatedAt(java.time.LocalDateTime.now());
            docMapper.updateById(update);
            ingestService.reindexAsync(doc.getId(), kbId, tenantId, doc.getFileName(), chunkSize, chunkOverlap);
        }
        return ApiResponse.ok(Map.of("submitted", docs.size()));
    }

    /** 原文档预览/下载：inline 可直接在浏览器打开，download 触发下载 */
    @GetMapping("/{kbId}/documents/{docId}/file")
    public ResponseEntity<byte[]> downloadDocument(@PathVariable Long kbId,
                                                   @PathVariable Long docId,
                                                   @RequestParam(defaultValue = "false") boolean download) {
        Long tenantId = TenantContext.getTenantId();
        resolveKb(kbId, tenantId);
        KbDocument doc = docMapper.selectOne(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getId, docId)
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        if (doc == null) {
            throw new BizException(404, "文档不存在或无权限");
        }
        byte[] content;
        try {
            content = jdbcTemplate.queryForObject(
                    "SELECT file_content FROM kb_document WHERE id = ? AND tenant_id = ?",
                    byte[].class, docId, tenantId);
        } catch (Exception e) {
            content = null;
        }
        if (content == null || content.length == 0) {
            throw new BizException(404, "该文档未留档原始内容，请重新上传");
        }
        String type = doc.getFileType() != null ? doc.getFileType().toLowerCase() : "";
        MediaType mediaType = switch (type) {
            case "pdf" -> MediaType.APPLICATION_PDF;
            case "json" -> MediaType.APPLICATION_JSON;
            case "csv" -> MediaType.parseMediaType("text/csv;charset=UTF-8");
            case "docx" -> MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
            default -> MediaType.parseMediaType("text/plain;charset=UTF-8");
        };
        String encodedName = java.net.URLEncoder.encode(doc.getFileName(), StandardCharsets.UTF_8)
                .replace("+", "%20");
        return ResponseEntity.ok()
                .contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        (download ? "attachment" : "inline") + "; filename*=UTF-8''" + encodedName)
                .body(content);
    }

    /* ---------------- 大文件分片上传（断点续传） ---------------- */

    private static final long MAX_CHUNKED_FILE_SIZE = 100L * 1024 * 1024;
    private static final long MAX_PART_SIZE = 6L * 1024 * 1024;

    @Data
    public static class InitUploadReq {
        private String fileName;
        private Long fileSize;
        private Integer totalParts;
    }

    @PostMapping("/{kbId}/uploads")
    public ApiResponse<Map<String, Object>> initUpload(@PathVariable Long kbId,
                                                      @RequestBody InitUploadReq req) {
        Long tenantId = TenantContext.getTenantId();
        resolveKb(kbId, tenantId);
        if (req == null || req.getFileName() == null || req.getFileName().isBlank()
                || req.getFileSize() == null || req.getTotalParts() == null) {
            throw new BizException(400, "分片上传参数不完整");
        }
        String fileName = cleanUploadFileName(req.getFileName());
        String ext = fileName.contains(".") ? fileName.substring(fileName.lastIndexOf(".") + 1).toLowerCase() : "";
        if (!List.of("pdf", "docx", "txt", "md", "csv", "json").contains(ext)) {
            throw new BizException(400, "不支持的文件格式: ." + ext);
        }
        long size = req.getFileSize();
        if (size <= 10L * 1024 * 1024) {
            throw new BizException(400, "10MB 以内的文件请使用普通上传");
        }
        if (size > MAX_CHUNKED_FILE_SIZE) {
            throw new BizException(400, "单文件大小不能超过 100MB");
        }
        int parts = req.getTotalParts();
        if (parts < 1 || parts > 200 || size > parts * MAX_PART_SIZE) {
            throw new BizException(400, "分片数量不合法");
        }
        String uploadId = UUID.randomUUID().toString().replace("-", "");
        jdbcTemplate.update(
                "INSERT INTO kb_upload_session (id, tenant_id, kb_id, user_id, file_name, file_size, total_parts) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?)",
                uploadId, tenantId, kbId, TenantContext.getUserId(), fileName, size, parts);
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("uploadId", uploadId);
        data.put("fileName", fileName);
        data.put("totalParts", parts);
        data.put("uploadedParts", List.of());
        return ApiResponse.ok(data);
    }

    /** 断点续传：按文件名+大小查找当前用户未完成的上传会话 */
    @GetMapping("/{kbId}/uploads/resume")
    public ApiResponse<Map<String, Object>> resumeUpload(@PathVariable Long kbId,
                                                         @RequestParam String fileName,
                                                         @RequestParam Long fileSize) {
        Long tenantId = TenantContext.getTenantId();
        resolveKb(kbId, tenantId);
        List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT id, total_parts FROM kb_upload_session "
                        + "WHERE tenant_id = ? AND kb_id = ? AND user_id = ? AND file_name = ? AND file_size = ? "
                        + "AND COALESCE(status, 'UPLOADING') <> 'CANCELLED' "
                        + "ORDER BY created_at DESC LIMIT 1",
                (rs, rowNum) -> Map.of("id", rs.getString("id"), "totalParts", rs.getInt("total_parts")),
                tenantId, kbId, TenantContext.getUserId(), fileName, fileSize);
        if (rows.isEmpty()) {
            return ApiResponse.ok(null);
        }
        String uploadId = String.valueOf(rows.get(0).get("id"));
        int total = ((Number) rows.get(0).get("totalParts")).intValue();
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("uploadId", uploadId);
        data.put("fileName", fileName);
        data.put("totalParts", total);
        data.put("uploadedParts", uploadedPartIndexes(uploadId, total));
        return ApiResponse.ok(data);
    }

    @GetMapping("/{kbId}/uploads/{uploadId}")
    public ApiResponse<Map<String, Object>> uploadStatus(@PathVariable Long kbId,
                                                         @PathVariable String uploadId) {
        Map<String, Object> session = requireUploadSession(uploadId, kbId);
        int total = ((Number) session.get("totalParts")).intValue();
        Map<String, Object> data = new java.util.LinkedHashMap<>(session);
        data.put("uploadedParts", uploadedPartIndexes(uploadId, total));
        return ApiResponse.ok(data);
    }

    @PutMapping("/{kbId}/uploads/{uploadId}/parts/{index}")
    public ApiResponse<Map<String, Object>> uploadPart(@PathVariable Long kbId,
                                                       @PathVariable String uploadId,
                                                       @PathVariable int index,
                                                       @RequestParam("file") MultipartFile part) throws IOException {
        Map<String, Object> session = requireUploadSession(uploadId, kbId);
        if ("CANCELLED".equals(session.get("status"))) {
            throw new BizException(400, "上传会话已取消，请重新发起上传");
        }
        int total = ((Number) session.get("totalParts")).intValue();
        if (index < 0 || index >= total) {
            throw new BizException(400, "分片序号超出范围");
        }
        if (part == null || part.isEmpty()) {
            throw new BizException(400, "分片内容为空");
        }
        if (part.getSize() > MAX_PART_SIZE) {
            throw new BizException(400, "单个分片不能超过 6MB");
        }
        Path dir = uploadDir(uploadId);
        Files.createDirectories(dir);
        Files.copy(part.getInputStream(), dir.resolve(partName(index)),
                java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("index", index);
        data.put("uploadedParts", uploadedPartIndexes(uploadId, total));
        return ApiResponse.ok(data);
    }

    @PostMapping("/{kbId}/uploads/{uploadId}/complete")
    public ApiResponse<KbDocument> completeUpload(@PathVariable Long kbId,
                                                  @PathVariable String uploadId,
                                                  @RequestParam(defaultValue = "false") boolean overwrite) throws IOException {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = resolveKb(kbId, tenantId);
        Map<String, Object> session = requireUploadSession(uploadId, kbId);
        if ("CANCELLED".equals(session.get("status"))) {
            throw new BizException(400, "上传会话已取消，请重新发起上传");
        }
        String fileName = String.valueOf(session.get("fileName"));
        long fileSize = ((Number) session.get("fileSize")).longValue();
        int total = ((Number) session.get("totalParts")).intValue();
        List<Integer> uploaded = uploadedPartIndexes(uploadId, total);
        if (uploaded.size() != total) {
            throw new BizException(400, "分片尚未上传完整（" + uploaded.size() + "/" + total + "）");
        }
        Path dir = uploadDir(uploadId);
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        for (int i = 0; i < total; i++) {
            try (java.io.InputStream in = Files.newInputStream(dir.resolve(partName(i)))) {
                in.transferTo(out);
            }
        }
        byte[] bytes = out.toByteArray();
        if (bytes.length != fileSize) {
            throw new BizException(400, "分片组装后的文件大小与声明不一致，请重新上传");
        }
        // 先判断同名，未确认覆盖时保留上传会话，前端确认后可用同一 uploadId 再次 complete
        String ext = fileName.contains(".") ? fileName.substring(fileName.lastIndexOf(".") + 1).toLowerCase() : "txt";
        KbDocument existing = docMapper.selectOne(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .eq(KbDocument::getFileName, fileName)
                .last("LIMIT 1"));
        if (existing != null && !overwrite) {
            throw new BizException(409, "知识库中已存在同名文档「" + fileName + "」，请选择覆盖更新或重命名");
        }
        // 清理临时文件与会话
        cleanupUpload(uploadId, dir);

        if (existing != null) {
            KbDocument overwritten = overwriteDocument(existing, kbId, tenantId, bytes, ext, kb);
            auditService.log("DOC_UPLOAD", "DOCUMENT", existing.getId(),
                    "分片覆盖上传文档「" + fileName + "」（知识库：" + kb.getName() + "）");
            return ApiResponse.ok(overwritten);
        }
        KbDocument doc = new KbDocument();
        doc.setKbId(kbId);
        doc.setTenantId(tenantId);
        doc.setFileName(fileName);
        doc.setFileType(ext);
        doc.setStatus("PENDING");
        doc.setChunkCount(0);
        doc.setTotalChunks(0);
        doc.setVersion(1);
        doc.setCreatedAt(java.time.LocalDateTime.now());
        doc.setUpdatedAt(java.time.LocalDateTime.now());
        doc.setFileContent(bytes);
        docMapper.insert(doc);
        int chunkSize = kb.getChunkSize() != null ? kb.getChunkSize() : 500;
        int chunkOverlap = kb.getChunkOverlap() != null ? kb.getChunkOverlap() : 80;
        ingestService.ingestAsync(doc.getId(), kbId, tenantId, bytes, fileName, chunkSize, chunkOverlap);
        auditService.log("DOC_UPLOAD", "DOCUMENT", doc.getId(),
                "分片上传文档「" + fileName + "」（知识库：" + kb.getName() + "）");
        return ApiResponse.ok(doc);
    }

    @DeleteMapping("/{kbId}/uploads/{uploadId}")
    public ApiResponse<Void> cancelUpload(@PathVariable Long kbId, @PathVariable String uploadId) {
        Map<String, Object> session = requireUploadSession(uploadId, kbId, true);
        // 幂等墓碑：保留 CANCELLED 记录使重复取消返回 200，且续传/状态查询不再命中该会话
        if (!"CANCELLED".equals(session.get("status"))) {
            jdbcTemplate.update(
                    "UPDATE kb_upload_session SET status = 'CANCELLED', cancelled_at = NOW() WHERE id = ? AND tenant_id = ?",
                    uploadId, TenantContext.getTenantId());
        }
        deleteTempFiles(uploadDir(uploadId));
        return ApiResponse.ok(null);
    }

    private KnowledgeBase resolveKb(Long kbId, Long tenantId) {
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        return kb;
    }

    private Map<String, Object> requireUploadSession(String uploadId, Long kbId) {
        return requireUploadSession(uploadId, kbId, false);
    }

    private Map<String, Object> requireUploadSession(String uploadId, Long kbId, boolean includeCancelled) {
        if (uploadId == null || !uploadId.matches("^[A-Za-z0-9-]{1,64}$")) {
            throw new BizException(400, "上传会话 ID 不合法");
        }
        List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT id, file_name, file_size, total_parts, COALESCE(status, 'UPLOADING') AS status FROM kb_upload_session "
                        + "WHERE id = ? AND kb_id = ? AND tenant_id = ? AND user_id = ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("uploadId", rs.getString("id"));
                    m.put("fileName", rs.getString("file_name"));
                    m.put("fileSize", rs.getLong("file_size"));
                    m.put("totalParts", rs.getInt("total_parts"));
                    m.put("status", rs.getString("status"));
                    return m;
                }, uploadId, kbId, TenantContext.getTenantId(), TenantContext.getUserId());
        if (!includeCancelled && !rows.isEmpty() && "CANCELLED".equals(rows.get(0).get("status"))) {
            throw new BizException(400, "上传会话已取消，请重新发起上传");
        }
        if (rows.isEmpty()) {
            throw new BizException(404, "上传会话不存在或已过期，请重新上传");
        }
        return rows.get(0);
    }

    private Path uploadDir(String uploadId) {
        return Path.of(System.getProperty("java.io.tmpdir"), "nexusrag-uploads", uploadId);
    }

    private String partName(int index) {
        return "part-" + index;
    }

    private List<Integer> uploadedPartIndexes(String uploadId, int total) {
        Path dir = uploadDir(uploadId);
        List<Integer> indexes = new ArrayList<>();
        for (int i = 0; i < total; i++) {
            if (Files.exists(dir.resolve(partName(i)))) {
                indexes.add(i);
            }
        }
        return indexes;
    }

    private void cleanupUpload(String uploadId, Path dir) {
        jdbcTemplate.update("DELETE FROM kb_upload_session WHERE id = ?", uploadId);
        deleteTempFiles(dir);
    }

    private void deleteTempFiles(Path dir) {
        try {
            if (Files.exists(dir)) {
                try (var stream = Files.list(dir)) {
                    stream.forEach(p -> {
                        try {
                            Files.deleteIfExists(p);
                        } catch (IOException ignored) {
                        }
                    });
                }
                Files.deleteIfExists(dir);
            }
        } catch (IOException ignored) {
        }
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
        private boolean lexicalFallback;
    }

    /** 相关性阈值：与聊天页使用同一份运行时配置，保证调试页与聊天页判定一致 */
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
                : runtimeConfig.getMinScore();
        double vectorWeight = req.getVectorWeight() != null
                ? Math.max(0.0, Math.min(1.0, req.getVectorWeight()))
                : 0.5;
        List<HybridSearchService.RetrievedChunk> candidates = hybridSearchService.search(kbId, tenantId, req.getQuery(), k * 2);
        List<RerankService.RerankResult> reranked = rerankService.rerank(req.getQuery(), candidates, k, vectorWeight);
        // 与聊天页同口径标记低相关分块（阈值 + 绝对相关守卫），调试页可直观看到「真实过滤逻辑」（P1-3）
        reranked.forEach(r -> r.setBelowThreshold(!RerankService.RerankResult.isRelevantOrExactCode(r, scoreThreshold)));
        long hitCount = reranked.stream().filter(r -> !Boolean.TRUE.equals(r.getBelowThreshold())).count();
        long latencyMs = System.currentTimeMillis() - start;
        return ApiResponse.ok(new SearchDebugResp(
                req.getQuery(), latencyMs, reranked,
                scoreThreshold, vectorWeight, 1.0 - vectorWeight, hitCount,
                hybridSearchService.getEmbeddingModelName(),
                hybridSearchService.getEmbeddingDimension(),
                rerankService.isExternalRerankEnabled() ? "external" : "lexical",
                !rerankService.isExternalRerankEnabled()));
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
        Long tenantId = TenantContext.getTenantId();
        // 跨租户/不存在的知识库统一 404，而不是返回空列表（资源授权语义一致）
        resolveKb(kbId, tenantId);
        List<KbDocument> docs = docMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId)
                .orderByDesc(KbDocument::getId));
        return ApiResponse.ok(docs);
    }

    /** 删除影响预览（C-05）：删除前向用户说明关联会话/评估/批次/Trace 的处置方式 */
    @GetMapping("/{kbId}/deletion-impact")
    public ApiResponse<Map<String, Object>> deletionImpact(@PathVariable Long kbId) {
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, TenantContext.getTenantId()));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        return ApiResponse.ok(computeDeletionImpact(kbId, TenantContext.getTenantId()));
    }

    private Map<String, Object> computeDeletionImpact(Long kbId, Long tenantId) {
        Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("conversations", countSql("SELECT COUNT(*) FROM conversation WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId));
        m.put("evaluations", countSql("SELECT COUNT(*) FROM rag_eval WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId));
        m.put("batches", countSql("SELECT COUNT(*) FROM rag_eval_batch WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId));
        m.put("traces", countSql("SELECT COUNT(*) FROM rag_trace WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId));
        return m;
    }

    private long countSql(String sql, Object... args) {
        Long n = jdbcTemplate.queryForObject(sql, Long.class, args);
        return n != null ? n : 0L;
    }

    @DeleteMapping("/{kbId}")
    @org.springframework.transaction.annotation.Transactional
    public ApiResponse<Map<String, Object>> deleteKb(@PathVariable Long kbId) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        Map<String, Object> impact = computeDeletionImpact(kbId, tenantId);
        // 会话与 Trace 保留并解绑 kbId；本库评估与回归批次一并清理，杜绝孤儿悬挂引用
        int unboundConvs = jdbcTemplate.update(
                "UPDATE conversation SET kb_id = NULL WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId);
        jdbcTemplate.update("UPDATE chat_session SET kb_id = NULL WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId);
        jdbcTemplate.update("UPDATE rag_trace SET kb_name = COALESCE(kb_name, ?), kb_id = NULL WHERE kb_id = ? AND tenant_id = ?",
                kb.getName(), kbId, tenantId);
        jdbcTemplate.update("DELETE FROM rag_eval_batch_item WHERE batch_id IN "
                + "(SELECT id FROM rag_eval_batch WHERE kb_id = ? AND tenant_id = ?)", kbId, tenantId);
        jdbcTemplate.update("DELETE FROM rag_eval_batch WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId);
        int deletedEvals = jdbcTemplate.update(
                "DELETE FROM rag_eval WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId);
        List<String> uploadIds = jdbcTemplate.queryForList(
                "SELECT id FROM kb_upload_session WHERE kb_id = ? AND tenant_id = ?", String.class, kbId, tenantId);
        jdbcTemplate.update("DELETE FROM kb_upload_session WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId);
        for (String uploadId : uploadIds) {
            deleteTempFiles(uploadDir(uploadId));
        }
        jdbcTemplate.update("DELETE FROM kb_chunk WHERE kb_id = ? AND tenant_id = ?", kbId, tenantId);
        docMapper.delete(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, tenantId));
        kbMapper.delete(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        auditService.log("KB_DELETE", "KNOWLEDGE_BASE", kbId, "删除知识库「" + kb.getName() + "」：解绑会话 "
                + unboundConvs + " 个、清理评估 " + deletedEvals + " 条");
        Map<String, Object> data = new java.util.LinkedHashMap<>(impact);
        data.put("unboundConversations", unboundConvs);
        data.put("deletedEvaluations", deletedEvals);
        return ApiResponse.ok(data);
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
        auditService.log("DOC_DELETE", "DOCUMENT", docId, "删除文档「" + doc.getFileName() + "」（知识库：" + kb.getName() + "）");
        return ApiResponse.ok(null);
    }
}
