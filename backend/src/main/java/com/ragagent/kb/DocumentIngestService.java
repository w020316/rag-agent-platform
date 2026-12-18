package com.ragagent.kb;

import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.embedding.EmbeddingModel;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Slf4j
@Service
@RequiredArgsConstructor
public class DocumentIngestService {

    private final KbDocumentMapper documentMapper;
    private final EmbeddingModel embeddingModel;
    private final JdbcTemplate jdbcTemplate;
    private final DocumentParserService parserService;

    private static final int CHUNK_SIZE = 500;
    private static final int CHUNK_OVERLAP = 80;
    private static final int EMBED_BATCH_SIZE = 16;

    /** 用户主动取消的文档 ID（严重 #9 配套：长任务可取消） */
    private static final java.util.Set<Long> CANCELLED_DOCS = java.util.concurrent.ConcurrentHashMap.newKeySet();

    /** 标记取消：向量化循环在每个批次开始时检查，命中后停止并将文档标记为「已取消」 */
    public void cancelIngest(Long docId) {
        CANCELLED_DOCS.add(docId);
    }

    private static boolean isCancelled(Long docId) {
        return CANCELLED_DOCS.remove(docId);
    }

    @Async
    public void ingestAsync(Long docId, Long kbId, Long tenantId, byte[] fileBytes, String fileName) {
        ingestAsync(docId, kbId, tenantId, fileBytes, fileName, CHUNK_SIZE, CHUNK_OVERLAP);
    }

    @Async
    public void ingestAsync(Long docId, Long kbId, Long tenantId, byte[] fileBytes, String fileName,
                            int chunkSize, int chunkOverlap) {
        try {
            updateStatus(docId, "PARSING", null, null);
            updateTotalChunks(docId, 0);
            String ext = extractExtension(fileName);
            String text = parserService.parseStream(new ByteArrayInputStream(fileBytes), ext);
            if (text == null || text.isBlank()) {
                throw new IllegalArgumentException("未能从文件中提取到有效文本内容");
            }
            processText(docId, kbId, tenantId, text, chunkSize, chunkOverlap);
        } catch (Exception e) {
            log.error("Document ingest failed for docId={}", docId, e);
            updateStatus(docId, "FAILED", null, friendlyIngestError(e));
        }
    }

    /** 重建索引（M-6）：使用留档的原始文件字节重新解析、切片、向量化 */
    @Async
    public void reindexAsync(Long docId, Long kbId, Long tenantId, String fileName, int chunkSize, int chunkOverlap) {
        try {
            // file_content 标记 select=false，须单独读取
            byte[] fileBytes = jdbcTemplate.queryForObject(
                    "SELECT file_content FROM kb_document WHERE id = ?", byte[].class, docId);
            if (fileBytes == null || fileBytes.length == 0) {
                throw new IllegalArgumentException("该文档未保留原始文件内容，无法重建索引，请删除后重新上传");
            }
            // 保留既有分块 ID：按 chunk_index 原地更新，避免已沉淀的评测期望分块失效
            updateStatus(docId, "PARSING", 0, null);
            updateTotalChunks(docId, 0);
            String ext = extractExtension(fileName);
            String text = parserService.parseStream(new ByteArrayInputStream(fileBytes), ext);
            if (text == null || text.isBlank()) {
                throw new IllegalArgumentException("未能从文件中提取到有效文本内容");
            }
            processText(docId, kbId, tenantId, text, chunkSize, chunkOverlap);
        } catch (Exception e) {
            log.error("Document reindex failed for docId={}", docId, e);
            updateStatus(docId, "FAILED", null, friendlyIngestError(e));
        }
    }

    @Async
    public void ingestAsync(Long docId, Long kbId, Long tenantId, String text) {
        try {
            processText(docId, kbId, tenantId, text);
        } catch (Exception e) {
            log.error("Document ingest failed for docId={}", docId, e);
            updateStatus(docId, "FAILED", null, friendlyIngestError(e));
        }
    }

    /**
     * 将入库异常转换为面向用户的友好文案（P0-2）：
     * 原始 JDBC/SQL 异常（含表名、占位符等内部信息）不得直接展示在文档列表中。
     */
    private String friendlyIngestError(Exception e) {
        String raw = e.getMessage() != null && !e.getMessage().isBlank() ? e.getMessage() : "";
        String lower = raw.toLowerCase(Locale.ROOT);
        if (e instanceof com.ragagent.common.BizException biz) {
            return biz.getMessage();
        }
        // 多通道路由已生成含通道数的友好文案（v2.8.0）
        if (e instanceof com.ragagent.ai.AiRoutingException routed) {
            return "向量化失败：" + routed.getFriendlyMessage();
        }
        // 上游模型限流/超时/鉴权/5xx 错误优先走统一友好化映射（与聊天口径一致）
        if (com.ragagent.ai.UpstreamFailure.isRetryable(e)
                || lower.contains("rpm") || lower.contains("rate limit") || lower.contains("timeout")
                || lower.contains("timed out") || lower.contains("openai") || lower.contains("http")) {
            return "向量化失败：" + com.ragagent.common.ModelErrorMessages.friendly(raw);
        }
        if (lower.contains("invalid byte sequence") || lower.contains("0x00")) {
            return "文档包含无法存储的特殊字符（如 NUL 空字节），系统已自动清洗但仍写入失败，请检查文件内容后重试";
        }
        if (lower.contains("embedding") || lower.contains("dimension") || lower.contains("vector")) {
            return "文本向量化失败（模型服务异常或维度不匹配），请稍后重试";
        }
        if (e instanceof IllegalArgumentException) {
            return raw.length() > 200 ? raw.substring(0, 200) : raw;
        }
        return "文档处理失败，请稍后重试或删除后重新上传（详细原因见服务端日志）";
    }

    private void processText(Long docId, Long kbId, Long tenantId, String text) throws InterruptedException {
        processText(docId, kbId, tenantId, text, CHUNK_SIZE, CHUNK_OVERLAP);
    }

    private void processText(Long docId, Long kbId, Long tenantId, String text, int chunkSize, int chunkOverlap) throws InterruptedException {
        if (isCancelled(docId)) {
            throw new com.ragagent.common.BizException(409, "处理已取消");
        }
        updateStatus(docId, "CHUNKING", null, null);
        List<String> chunks = splitText(text, chunkSize, chunkOverlap);
        // 回写总切片数：前端可据此展示真实进度百分比与预计剩余（运维治理）
        updateTotalChunks(docId, chunks.size());

        updateStatus(docId, "EMBEDDING", null, null);
        int chunkIndex = 0;
        for (int start = 0; start < chunks.size(); start += EMBED_BATCH_SIZE) {
            if (isCancelled(docId)) {
                // 已写入的分块保留（可检索），状态标记为已取消以便用户重试或删除
                throw new com.ragagent.common.BizException(409, "处理已取消（已完成 " + chunkIndex + "/" + chunks.size() + " 个分片）");
            }
            List<String> batch = chunks.subList(start, Math.min(start + EMBED_BATCH_SIZE, chunks.size()));
            List<TextSegment> segments = batch.stream().map(TextSegment::from).toList();
            List<Embedding> embeddings = embedWithRetry(segments);

            for (int i = 0; i < batch.size(); i++) {
                String vectorLiteral = toPgVectorLiteral(embeddings.get(i).vector());
                int updated = jdbcTemplate.update(
                        "UPDATE kb_chunk SET kb_id = ?, content = ?, embedding = ?::vector "
                                + "WHERE doc_id = ? AND tenant_id = ? AND chunk_index = ?",
                        kbId, batch.get(i), vectorLiteral, docId, tenantId, chunkIndex
                );
                if (updated == 0) {
                    jdbcTemplate.update(
                            "INSERT INTO kb_chunk (doc_id, kb_id, tenant_id, chunk_index, content, embedding) VALUES (?, ?, ?, ?, ?, ?::vector)",
                            docId, kbId, tenantId, chunkIndex, batch.get(i), vectorLiteral
                    );
                }
                chunkIndex++;
            }
            // 增量回写已完成的分片数（严重 #9：大文档「0 个分片」误导用户以为卡死）
            updateStatus(docId, "EMBEDDING", chunkIndex, null);
            if (start + EMBED_BATCH_SIZE < chunks.size()) {
                Thread.sleep(500);
            }
        }
        // 清理本次切片后多出来的旧分块（例如重建后切片数减少）
        jdbcTemplate.update(
                "DELETE FROM kb_chunk WHERE doc_id = ? AND tenant_id = ? AND chunk_index >= ?",
                docId, tenantId, chunks.size());
        updateStatus(docId, "READY", chunks.size(), null);
    }

    private void updateTotalChunks(Long docId, int totalChunks) {
        KbDocument update = new KbDocument();
        update.setId(docId);
        update.setTotalChunks(totalChunks);
        documentMapper.updateById(update);
    }

    private void updateStatus(Long docId, String status, Integer chunkCount, String errorMessage) {
        KbDocument update = new KbDocument();
        update.setId(docId);
        update.setStatus(status);
        if (chunkCount != null) {
            update.setChunkCount(chunkCount);
        }
        if (errorMessage != null) {
            update.setErrorMessage(errorMessage);
        }
        documentMapper.updateById(update);
    }

    private String extractExtension(String filename) {
        if (filename == null) {
            return "txt";
        }
        int idx = filename.lastIndexOf('.');
        if (idx < 0 || idx == filename.length() - 1) {
            return "txt";
        }
        return filename.substring(idx + 1).toLowerCase(Locale.ROOT);
    }

    /** 单批 embedding 的最大尝试次数：首次 + 5 次退避重试（等待 1/2/4/8/16 秒，封顶 20 秒；429 优先遵循 Retry-After） */
    private static final int EMBED_MAX_ATTEMPTS = 6;
    private static final long EMBED_MAX_BACKOFF_MS = 20_000L;

    /**
     * v2.8.0：识别 429/5xx/超时/连接失败，退避重试 5 次（等待 1/2/4/8/16 秒，封顶 20 秒；共 6 次尝试），
     * 上游给出 Retry-After 时优先按该时长等待；仍失败才抛错由调用方标记文档 FAILED 并落 error_message。
     * 非瞬时错误（如维度不匹配、参数错误）立即失败，不做无意义的重复请求。
     */
    private List<Embedding> embedWithRetry(List<TextSegment> segments) throws InterruptedException {
        RuntimeException lastError = null;
        for (int attempt = 1; attempt <= EMBED_MAX_ATTEMPTS; attempt++) {
            try {
                return embeddingModel.embedAll(segments).content();
            } catch (RuntimeException e) {
                lastError = e;
                boolean retryable = com.ragagent.ai.UpstreamFailure.isRetryable(e)
                        || e instanceof com.ragagent.ai.AiRoutingException;
                log.warn("Embedding attempt {}/{} failed (retryable={}): {}",
                        attempt, EMBED_MAX_ATTEMPTS, retryable, e.getMessage());
                if (!retryable) {
                    break;
                }
                if (attempt < EMBED_MAX_ATTEMPTS) {
                    long retryAfter = com.ragagent.ai.UpstreamFailure.retryAfterMillis(e);
                    long delay = retryAfter > 0
                            ? retryAfter
                            : (1000L << (attempt - 1));
                    Thread.sleep(Math.min(delay, EMBED_MAX_BACKOFF_MS));
                }
            }
        }
        throw lastError;
    }

    /**
     * 段落感知分块（M-6）：
     * 1. 以空行分隔的段落为基本组装单元，段落内部（Markdown 表格、代码块、列表）不再被切断；
     * 2. 段落之间不设置重叠，避免相邻分块出现大段重复内容；
     * 3. 仅当单个段落超过 chunkSize 时，退化为按行切分 / 硬切分，并在硬切分处保留 overlap。
     */
    public List<String> splitText(String text, int chunkSize, int overlap) {
        if (chunkSize <= 0) {
            throw new IllegalArgumentException("chunkSize must be positive");
        }
        if (overlap < 0 || overlap >= chunkSize) {
            throw new IllegalArgumentException("overlap must be >= 0 and < chunkSize");
        }
        List<String> result = new ArrayList<>();
        if (text == null || text.isBlank()) {
            return result;
        }
        String normalized = DocumentParserService.sanitize(text).replace("\r\n", "\n").trim();
        if (normalized.isEmpty()) {
            return result;
        }

        // 1. 按空行拆分为段落块（表格/代码块等连续行保持完整）
        List<String> blocks = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        for (String line : normalized.split("\n", -1)) {
            if (line.isBlank()) {
                if (current.length() > 0) {
                    blocks.add(current.toString());
                    current.setLength(0);
                }
            } else {
                if (current.length() > 0) {
                    current.append('\n');
                }
                current.append(line);
            }
        }
        if (current.length() > 0) {
            blocks.add(current.toString());
        }

        // 2. 组装段落块为 chunk
        StringBuilder chunk = new StringBuilder();
        for (String block : blocks) {
            if (block.length() > chunkSize) {
                // 先落盘已组装内容
                if (chunk.length() > 0) {
                    result.add(chunk.toString());
                    chunk.setLength(0);
                }
                result.addAll(splitOversizedBlock(block, chunkSize, overlap));
                continue;
            }
            int projected = chunk.length() == 0 ? block.length() : chunk.length() + 1 + block.length();
            if (projected > chunkSize && chunk.length() > 0) {
                result.add(chunk.toString());
                chunk.setLength(0);
            }
            if (chunk.length() > 0) {
                chunk.append('\n');
            }
            chunk.append(block);
        }
        if (chunk.length() > 0) {
            result.add(chunk.toString());
        }
        return result;
    }

    /** 超长段落切分：优先按行边界，单行仍超限时硬切分并保留 overlap */
    private List<String> splitOversizedBlock(String block, int chunkSize, int overlap) {
        List<String> pieces = new ArrayList<>();
        for (String line : block.split("\n", -1)) {
            if (line.length() <= chunkSize) {
                pieces.add(line);
            } else {
                int start = 0;
                while (start < line.length()) {
                    int end = Math.min(start + chunkSize, line.length());
                    pieces.add(line.substring(start, end));
                    if (end == line.length()) {
                        break;
                    }
                    start = Math.max(0, end - overlap);
                }
            }
        }
        // 将行片段再组装为不超过 chunkSize 的分块
        List<String> result = new ArrayList<>();
        StringBuilder chunk = new StringBuilder();
        for (String piece : pieces) {
            int projected = chunk.length() == 0 ? piece.length() : chunk.length() + 1 + piece.length();
            if (projected > chunkSize && chunk.length() > 0) {
                result.add(chunk.toString());
                chunk.setLength(0);
            }
            if (chunk.length() > 0) {
                chunk.append('\n');
            }
            chunk.append(piece);
        }
        if (chunk.length() > 0) {
            result.add(chunk.toString());
        }
        return result;
    }

    private String toPgVectorLiteral(float[] vector) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < vector.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(vector[i]);
        }
        sb.append("]");
        return sb.toString();
    }
}
