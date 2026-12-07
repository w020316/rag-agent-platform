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

    @Async
    public void ingestAsync(Long docId, Long kbId, Long tenantId, byte[] fileBytes, String fileName) {
        try {
            updateStatus(docId, "PARSING", null, null);
            String ext = extractExtension(fileName);
            String text = parserService.parseStream(new ByteArrayInputStream(fileBytes), ext);
            if (text == null || text.isBlank()) {
                throw new IllegalArgumentException("未能从文件中提取到有效文本内容");
            }
            processText(docId, kbId, tenantId, text);
        } catch (Exception e) {
            log.error("Document ingest failed for docId={}", docId, e);
            String msg = e.getMessage() != null && !e.getMessage().isBlank()
                    ? e.getMessage()
                    : e.getClass().getSimpleName();
            if (msg.length() > 500) {
                msg = msg.substring(0, 500);
            }
            updateStatus(docId, "FAILED", null, msg);
        }
    }

    @Async
    public void ingestAsync(Long docId, Long kbId, Long tenantId, String text) {
        try {
            processText(docId, kbId, tenantId, text);
        } catch (Exception e) {
            log.error("Document ingest failed for docId={}", docId, e);
            String msg = e.getMessage() != null && !e.getMessage().isBlank()
                    ? e.getMessage()
                    : e.getClass().getSimpleName();
            if (msg.length() > 500) {
                msg = msg.substring(0, 500);
            }
            updateStatus(docId, "FAILED", null, msg);
        }
    }

    private void processText(Long docId, Long kbId, Long tenantId, String text) throws InterruptedException {
        updateStatus(docId, "CHUNKING", null, null);
        List<String> chunks = splitText(text, CHUNK_SIZE, CHUNK_OVERLAP);

        updateStatus(docId, "EMBEDDING", null, null);
        int chunkIndex = 0;
        for (int start = 0; start < chunks.size(); start += EMBED_BATCH_SIZE) {
            List<String> batch = chunks.subList(start, Math.min(start + EMBED_BATCH_SIZE, chunks.size()));
            List<TextSegment> segments = batch.stream().map(TextSegment::from).toList();
            List<Embedding> embeddings = embedWithRetry(segments);

            for (int i = 0; i < batch.size(); i++) {
                String vectorLiteral = toPgVectorLiteral(embeddings.get(i).vector());
                jdbcTemplate.update(
                        "INSERT INTO kb_chunk (doc_id, kb_id, tenant_id, chunk_index, content, embedding) VALUES (?, ?, ?, ?, ?, ?::vector)",
                        docId, kbId, tenantId, chunkIndex++, batch.get(i), vectorLiteral
                );
            }
            if (start + EMBED_BATCH_SIZE < chunks.size()) {
                Thread.sleep(500);
            }
        }
        updateStatus(docId, "READY", chunks.size(), null);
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

    private List<Embedding> embedWithRetry(List<TextSegment> segments) throws InterruptedException {
        RuntimeException lastError = null;
        for (int attempt = 1; attempt <= 3; attempt++) {
            try {
                return embeddingModel.embedAll(segments).content();
            } catch (RuntimeException e) {
                lastError = e;
                log.warn("Embedding attempt {}/3 failed: {}", attempt, e.getMessage());
                if (attempt < 3) {
                    Thread.sleep(2000L * attempt);
                }
            }
        }
        throw lastError;
    }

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
        String normalized = text.replace("\r\n", "\n").trim();
        int start = 0;
        while (start < normalized.length()) {
            int end = Math.min(start + chunkSize, normalized.length());
            result.add(normalized.substring(start, end));
            if (end == normalized.length()) {
                break;
            }
            start = Math.max(0, end - overlap);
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
