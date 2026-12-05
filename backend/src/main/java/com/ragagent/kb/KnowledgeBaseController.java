package com.ragagent.kb;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.rag.HybridSearchService;
import com.ragagent.security.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@RequestMapping("/api/kb")
@RequiredArgsConstructor
public class KnowledgeBaseController {

    private final KnowledgeBaseMapper kbMapper;
    private final KbDocumentMapper docMapper;
    private final DocumentIngestService ingestService;
    private final DocumentParserService parserService;
    private final HybridSearchService hybridSearchService;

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
        String content = parserService.parse(file);
        if (content.isBlank()) {
            throw new BizException(400, "未能从文件中提取到有效文本内容");
        }
        String originalName = file.getOriginalFilename() != null ? file.getOriginalFilename() : "untitled.txt";

        KbDocument doc = new KbDocument();
        doc.setKbId(kbId);
        doc.setTenantId(tenantId);
        doc.setFileName(originalName);
        doc.setFileType(originalName.contains(".") ? originalName.substring(originalName.lastIndexOf(".") + 1) : "txt");
        doc.setStatus("PENDING");
        doc.setChunkCount(0);
        docMapper.insert(doc);

        ingestService.ingestAsync(doc.getId(), kbId, tenantId, content);
        return ApiResponse.ok(doc);
    }

    @Data
    public static class SearchDebugReq {
        @NotBlank(message = "查询内容不能为空")
        private String query;
        private Integer topK = 5;
    }

    @PostMapping("/{kbId}/search-debug")
    public ApiResponse<List<HybridSearchService.RetrievedChunk>> searchDebug(
            @PathVariable Long kbId,
            @Valid @RequestBody SearchDebugReq req) {
        Long tenantId = TenantContext.getTenantId();
        KnowledgeBase kb = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getId, kbId)
                .eq(KnowledgeBase::getTenantId, tenantId));
        if (kb == null) {
            throw new BizException(404, "知识库不存在或无权限");
        }
        int k = req.getTopK() != null ? Math.min(Math.max(req.getTopK(), 1), 20) : 5;
        return ApiResponse.ok(hybridSearchService.search(kbId, tenantId, req.getQuery(), k));
    }

    @GetMapping("/{kbId}/documents")
    public ApiResponse<List<KbDocument>> listDocuments(@PathVariable Long kbId) {
        List<KbDocument> docs = docMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getTenantId, TenantContext.getTenantId())
                .orderByDesc(KbDocument::getId));
        return ApiResponse.ok(docs);
    }
}
