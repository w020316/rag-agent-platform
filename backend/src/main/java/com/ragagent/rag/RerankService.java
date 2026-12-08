package com.ragagent.rag;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;

import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class RerankService {

    private final ObjectMapper objectMapper;
    private final RestTemplate restTemplate = new RestTemplate();

    @Value("${rag.rerank.url:}")
    private String rerankUrl;

    @Value("${rag.rerank.api-key:}")
    private String rerankApiKey;

    @Value("${rag.rerank.model:BAAI/bge-reranker-v2-m3}")
    private String rerankModel;

    @Data
    public static class RerankResult {
        private Long chunkId;
        private Long docId;
        private String fileName;
        private String content;
        private double baseScore;
        private double rerankScore;
        private Double vectorScore;
        private Double fulltextScore;
        private double score;

        public RerankResult(Long chunkId, Long docId, String content, double baseScore, double rerankScore) {
            this(chunkId, docId, null, content, baseScore, rerankScore, null, null, rerankScore);
        }

        public RerankResult(Long chunkId, Long docId, String fileName, String content,
                            double baseScore, double rerankScore,
                            Double vectorScore, Double fulltextScore, double score) {
            this.chunkId = chunkId;
            this.docId = docId;
            this.fileName = fileName;
            this.content = content;
            this.baseScore = baseScore;
            this.rerankScore = rerankScore;
            this.vectorScore = vectorScore;
            this.fulltextScore = fulltextScore;
            this.score = score;
        }
    }

    public List<RerankResult> rerank(String query, List<HybridSearchService.RetrievedChunk> chunks, int topK) {
        if (chunks == null || chunks.isEmpty()) {
            return List.of();
        }
        int limit = Math.min(Math.max(topK, 1), chunks.size());

        if (StringUtils.hasText(rerankUrl)) {
            try {
                return callExternalRerank(query, chunks, limit);
            } catch (Exception e) {
                log.warn("External rerank failed, falling back to lexical rerank: {}", e.getMessage());
            }
        }

        return lexicalFallbackRerank(query, chunks, limit);
    }

    private List<RerankResult> callExternalRerank(String query, List<HybridSearchService.RetrievedChunk> chunks, int limit) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", rerankModel);
        body.put("query", query);
        body.put("documents", chunks.stream().map(HybridSearchService.RetrievedChunk::getContent).toList());
        body.put("top_n", limit);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (StringUtils.hasText(rerankApiKey)) {
            headers.setBearerAuth(rerankApiKey);
        }

        ResponseEntity<String> resp = restTemplate.postForEntity(rerankUrl, new HttpEntity<>(body, headers), String.class);
        JsonNode root = objectMapper.readTree(resp.getBody());
        JsonNode results = root.has("results") ? root.get("results") : root.get("data");
        if (results == null || !results.isArray()) {
            throw new IllegalStateException("Unexpected rerank response format");
        }

        List<RerankResult> reranked = new ArrayList<>();
        for (JsonNode item : results) {
            int idx = item.get("index").asInt();
            double score = item.has("relevance_score") ? item.get("relevance_score").asDouble() : item.path("score").asDouble(0.0);
            if (idx >= 0 && idx < chunks.size()) {
                HybridSearchService.RetrievedChunk c = chunks.get(idx);
                reranked.add(new RerankResult(
                        c.getChunkId(), c.getDocId(), c.getFileName(), c.getContent(),
                        c.getScore(), score, c.getVectorScore(), c.getFulltextScore(), score
                ));
            }
        }
        reranked.sort(Comparator.comparingDouble(RerankResult::getRerankScore).reversed());
        return reranked.subList(0, Math.min(limit, reranked.size()));
    }

    private List<RerankResult> lexicalFallbackRerank(String query, List<HybridSearchService.RetrievedChunk> chunks, int limit) {
        Set<String> queryTerms = tokenize(query);
        List<RerankResult> results = new ArrayList<>(chunks.size());

        for (HybridSearchService.RetrievedChunk c : chunks) {
            double lexicalOverlap = computeOverlap(queryTerms, c.getContent());
            double combined = 0.65 * c.getScore() + 0.35 * lexicalOverlap;
            results.add(new RerankResult(
                    c.getChunkId(), c.getDocId(), c.getFileName(), c.getContent(),
                    c.getScore(), combined, c.getVectorScore(), c.getFulltextScore(), combined
            ));
        }

        results.sort(Comparator.comparingDouble(RerankResult::getRerankScore).reversed());
        return results.subList(0, Math.min(limit, results.size()));
    }

    private Set<String> tokenize(String text) {
        if (!StringUtils.hasText(text)) {
            return Set.of();
        }
        String[] parts = text.toLowerCase(Locale.ROOT).split("[\\s\\p{Punct}]+");
        Set<String> tokens = new HashSet<>();
        for (String p : parts) {
            if (!p.isBlank()) {
                tokens.add(p);
            }
        }
        return tokens;
    }

    private double computeOverlap(Set<String> queryTerms, String content) {
        if (queryTerms.isEmpty() || !StringUtils.hasText(content)) {
            return 0.0;
        }
        String lower = content.toLowerCase(Locale.ROOT);
        int matched = 0;
        for (String term : queryTerms) {
            if (lower.contains(term)) {
                matched++;
            }
        }
        return (double) matched / queryTerms.size();
    }
}
