package com.ragagent.rag;

import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.model.embedding.EmbeddingModel;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.*;

@Service
@RequiredArgsConstructor
public class HybridSearchService {

    private final EmbeddingModel embeddingModel;
    private final JdbcTemplate jdbcTemplate;

    private static final int RRF_K = 60;

    @Data
    public static class RetrievedChunk {
        private Long chunkId;
        private Long docId;
        private String fileName;
        private String content;
        private double score;
        private Double vectorScore;
        private Double fulltextScore;

        public RetrievedChunk() {
        }

        public RetrievedChunk(Long chunkId, Long docId, String content, double score) {
            this(chunkId, docId, content, score, null, null);
        }

        public RetrievedChunk(Long chunkId, Long docId, String content, double score, Double vectorScore, Double fulltextScore) {
            this.chunkId = chunkId;
            this.docId = docId;
            this.content = content;
            this.score = score;
            this.vectorScore = vectorScore;
            this.fulltextScore = fulltextScore;
        }
    }

    public List<RetrievedChunk> search(Long kbId, Long tenantId, String query, int topK) {
        Embedding queryEmbedding = embeddingModel.embed(query).content();
        String vectorLiteral = toPgVectorLiteral(queryEmbedding.vector());
        boolean hasCjk = query.chars()
                .anyMatch(c -> Character.UnicodeScript.of(c) == Character.UnicodeScript.HAN);

        // 1. 向量检索 Top 2*topK（同时取真实余弦相似度，而非排名分）
        record VectorHit(long id, double similarity) {}
        List<VectorHit> vectorHits = jdbcTemplate.query(
                "SELECT id, 1 - (embedding <=> ?::vector) AS similarity FROM kb_chunk " +
                        "WHERE kb_id = ? AND tenant_id = ? ORDER BY embedding <=> ?::vector LIMIT ?",
                (rs, rowNum) -> new VectorHit(rs.getLong("id"), rs.getDouble("similarity")),
                vectorLiteral, kbId, tenantId, vectorLiteral, topK * 2
        );

        // 2. 全文检索 Top 2*topK；中文（无分词器）退化为子串匹配兜底通道
        List<Long> ftsIds = new ArrayList<>(jdbcTemplate.query(
                "SELECT id FROM kb_chunk WHERE kb_id = ? AND tenant_id = ? AND content_tsv @@ plainto_tsquery('simple', ?) " +
                        "ORDER BY ts_rank(content_tsv, plainto_tsquery('simple', ?)) DESC LIMIT ?",
                (rs, rowNum) -> rs.getLong("id"),
                kbId, tenantId, query, query, topK * 2
        ));
        if (hasCjk) {
            Set<Long> seen = new HashSet<>(ftsIds);
            jdbcTemplate.query(
                    "SELECT id FROM kb_chunk WHERE kb_id = ? AND tenant_id = ? AND content ILIKE ? LIMIT ?",
                    rs -> {
                        long id = rs.getLong("id");
                        if (seen.add(id)) {
                            ftsIds.add(id);
                        }
                    },
                    kbId, tenantId, "%" + query + "%", topK * 2
            );
        }

        // 3. RRF 融合排序
        Map<Long, Double> rrfScores = new HashMap<>();
        Map<Long, Double> vectorRankScores = new HashMap<>();
        Map<Long, Double> ftsRankScores = new HashMap<>();
        for (int i = 0; i < vectorHits.size(); i++) {
            VectorHit hit = vectorHits.get(i);
            long id = hit.id();
            rrfScores.merge(id, 1.0 / (RRF_K + i + 1), Double::sum);
            vectorRankScores.putIfAbsent(id, hit.similarity());
        }
        for (int i = 0; i < ftsIds.size(); i++) {
            Long id = ftsIds.get(i);
            rrfScores.merge(id, 1.0 / (RRF_K + i + 1), Double::sum);
            ftsRankScores.putIfAbsent(id, 1.0 / (i + 1));
        }

        List<Long> topIds = rrfScores.entrySet().stream()
                .sorted(Map.Entry.<Long, Double>comparingByValue().reversed())
                .limit(topK)
                .map(Map.Entry::getKey)
                .toList();

        if (topIds.isEmpty()) {
            return List.of();
        }

        String placeholders = String.join(",", Collections.nCopies(topIds.size(), "?"));
        String sql = "SELECT c.id, c.doc_id, c.content, d.file_name FROM kb_chunk c " +
                "LEFT JOIN kb_document d ON d.id = c.doc_id " +
                "WHERE c.id IN (" + placeholders + ") AND c.tenant_id = ?";
        List<Object> params = new ArrayList<>(topIds);
        params.add(tenantId);
        List<RetrievedChunk> chunks = jdbcTemplate.query(sql, (rs, rowNum) -> {
            long id = rs.getLong("id");
            RetrievedChunk chunk = new RetrievedChunk(
                    id,
                    rs.getLong("doc_id"),
                    rs.getString("content"),
                    rrfScores.getOrDefault(id, 0.0),
                    vectorRankScores.getOrDefault(id, 0.0),
                    ftsRankScores.getOrDefault(id, 0.0)
            );
            chunk.setFileName(rs.getString("file_name"));
            return chunk;
        }, params.toArray());

        chunks.sort(Comparator.comparingDouble(RetrievedChunk::getScore).reversed());
        return chunks;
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
