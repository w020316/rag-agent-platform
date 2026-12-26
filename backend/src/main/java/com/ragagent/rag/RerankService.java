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

    /** 绝对相关守卫：词法重叠为 0 时，向量余弦相似度低于该值的分块不进入引用（避免「无答案仍附低相关引用」） */
    public static final double ABSOLUTE_VECTOR_GUARD = 0.70;

    /** 精确型号/短编号完整词边界命中的分数下限与加权，确保默认 minScore=0.5 下不被近似编号挤掉 */
    public static final double EXACT_CODE_SCORE_FLOOR = 0.80;
    public static final double EXACT_CODE_SCORE_BONUS = 0.10;

    @Data
    public static class RerankResult {
        private Long chunkId;
        private Long docId;
        private Integer chunkIndex;
        private String fileName;
        private String content;
        private double baseScore;
        private double rerankScore;
        private Double vectorScore;
        private Double fulltextScore;
        /** 词法重叠度（0~1）：查询词元在分块中的覆盖率，词法兜底重排时直接参与融合分计算 */
        private double lexicalScore;
        /** 是否由词法兜底重排产生（绝对相关守卫仅作用于本地融合分，不干扰外部重排模型的评分口径） */
        private boolean lexicalFallback;
        private double score;
        /** 仅检索调试使用：该分块是否低于当前生效相关性阈值（P1-3） */
        private Boolean belowThreshold;
        /** 是否精确命中问题中的型号/代号（P1-07 代号豁免：绕过固定 minScore 假阴性） */
        private boolean exactCodeHit;

        /**
         * 相关性判定（v2.8.0）：
         * 1) 融合分（0.5*向量余弦 + 0.5*词法重叠）必须达到阈值（默认 0.5）；
         * 2) 绝对相关守卫：词法重叠为 0 时，仅当向量相似度 ≥ 0.70 才允许进入引用。
         * 未命中的提问（如知识库中不存在的产品名）因此不会附带低相关引用。
         */
        public static boolean isRelevant(RerankResult result, double minScore) {
            if (result == null) {
                return false;
            }
            if (result.getRerankScore() < minScore) {
                return false;
            }
            // 显式阈值 0 表示用户明确关闭阈值过滤，绝对相关守卫同样不拦截
            if (minScore <= 0.0) {
                return true;
            }
            if (result.isLexicalFallback() && result.getLexicalScore() <= 0.0) {
                double vector = result.getVectorScore() != null ? result.getVectorScore() : 0.0;
                return vector >= ABSOLUTE_VECTOR_GUARD;
            }
            return true;
        }

        /** 精确代号命中且向量分不太低（<0.25 仍拦截纯噪声）时豁免阈值；普通阈值规则不变 */
        public static boolean isRelevantOrExactCode(RerankResult result, double minScore) {
            if (result == null) return false;
            if (isRelevant(result, minScore)) return true;
            return result.isExactCodeHit()
                    && (result.getVectorScore() == null || result.getVectorScore() >= 0.25);
        }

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
        return rerank(query, chunks, topK, 0.5);
    }

    /**
     * 可调权重重排（P1-3 检索调试）：vectorWeight 为向量余弦权重，词法重叠权重为 1-vectorWeight。
     * 外部重排服务启用时权重不参与计算（由重排模型给出分数），调用方可通过 isExternalRerankEnabled() 回显。
     */
    public List<RerankResult> rerank(String query, List<HybridSearchService.RetrievedChunk> chunks, int topK,
                                     double vectorWeight) {
        if (chunks == null || chunks.isEmpty()) {
            return List.of();
        }
        int limit = Math.min(Math.max(topK, 1), chunks.size());

        List<String> exactCodes = HybridSearchService.extractExactCodes(query);
        if (StringUtils.hasText(rerankUrl)) {
            try {
                // 外部重排多取少量候选，避免精确代号候选在返回前被截掉
                int externalTopN = Math.min(chunks.size(), Math.max(limit, 10));
                List<RerankResult> external = callExternalRerank(query, chunks, externalTopN);
                for (RerankResult r : external) {
                    r.setExactCodeHit(matchesExactCode(r.getContent(), exactCodes));
                }
                return prioritizeExactCodeHits(external, limit);
            } catch (Exception e) {
                log.warn("External rerank failed, falling back to lexical rerank: {}", e.getMessage());
            }
        }

        double weight = Math.max(0.0, Math.min(1.0, vectorWeight));
        return lexicalFallbackRerank(query, chunks, limit, weight);
    }

    public static boolean matchesExactCode(String content, List<String> codes) {
        if (content == null || codes == null || codes.isEmpty()) return false;
        for (String code : codes) {
            if (HybridSearchService.containsExactCode(content, code)) return true;
        }
        return false;
    }

    /** 在截断 topK 前为精确代号命中保留最多 2 个前部位置（按原分数排序），返回总数不超过 limit */
    static List<RerankResult> prioritizeExactCodeHits(List<RerankResult> sortedCandidates, int limit) {
        if (sortedCandidates == null || sortedCandidates.isEmpty()) return List.of();
        int safeLimit = Math.max(1, limit);
        List<RerankResult> priority = new ArrayList<>();
        for (RerankResult r : sortedCandidates) {
            if (r.isExactCodeHit() && priority.size() < Math.min(2, safeLimit)) priority.add(r);
        }
        List<RerankResult> out = new ArrayList<>(priority);
        for (RerankResult r : sortedCandidates) {
            if (out.size() >= safeLimit) break;
            if (!priority.contains(r)) out.add(r);
        }
        return out;
    }

    /** 当前是否启用了外部重排服务 */
    public boolean isExternalRerankEnabled() {
        return StringUtils.hasText(rerankUrl);
    }

    public String getRerankModelName() {
        return rerankModel;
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
                RerankResult rr = new RerankResult(
                        c.getChunkId(), c.getDocId(), c.getFileName(), c.getContent(),
                        c.getScore(), score, c.getVectorScore(), c.getFulltextScore(), score
                );
                rr.setChunkIndex(c.getChunkIndex());
                rr.setLexicalScore(computeOverlap(tokenize(query), c.getContent()));
                reranked.add(rr);
            }
        }
        reranked.sort(Comparator.comparingDouble(RerankResult::getRerankScore).reversed());
        return reranked.subList(0, Math.min(limit, reranked.size()));
    }

    /**
     * 词法兜底重排。旧实现存在两个致命缺陷导致 RAG 主链路全军覆没：
     * 1. 中文查询按空白/标点分词后整句成为一个 token，与原文几乎不可能整体匹配，overlap 恒为 0；
     * 2. 融合分使用 RRF 排名分（上限约 0.033），乘以权重后整体低于相关性阈值，所有分块被过滤。
     * 新实现：中文按 CJK 双字 bigram 分词、英文数字按词元分词；
     * 融合分 = 0.5 * 向量余弦相似度 + 0.5 * 词法重叠度（两者均为 0~1 归一化分数量纲）。
     */
    private List<RerankResult> lexicalFallbackRerank(String query, List<HybridSearchService.RetrievedChunk> chunks,
                                                     int limit, double vectorWeight) {
        Set<String> queryTerms = tokenize(query);
        List<RerankResult> results = new ArrayList<>(chunks.size());
        double lexicalWeight = 1.0 - vectorWeight;

        for (HybridSearchService.RetrievedChunk c : chunks) {
            double lexicalOverlap = computeOverlap(queryTerms, c.getContent());
            double vectorSim = c.getVectorScore() != null ? Math.max(0.0, c.getVectorScore()) : 0.0;
            double combined = vectorWeight * vectorSim + lexicalWeight * lexicalOverlap;
            RerankResult rr = new RerankResult(
                    c.getChunkId(), c.getDocId(), c.getFileName(), c.getContent(),
                    c.getScore(), combined, c.getVectorScore(), c.getFulltextScore(), combined
            );
            rr.setChunkIndex(c.getChunkIndex());
            rr.setLexicalScore(lexicalOverlap);
            rr.setLexicalFallback(true);
            results.add(rr);
        }

        List<String> exactCodes = HybridSearchService.extractExactCodes(query);
        for (RerankResult rr : results) {
            boolean exactHit = matchesExactCode(rr.getContent(), exactCodes);
            rr.setExactCodeHit(exactHit);
            if (exactHit) {
                double boosted = Math.min(1.0, Math.max(rr.getRerankScore(), EXACT_CODE_SCORE_FLOOR) + EXACT_CODE_SCORE_BONUS);
                rr.setRerankScore(boosted);
                rr.setScore(boosted);
            }
        }
        results.sort(Comparator.comparing(RerankResult::isExactCodeHit).reversed()
                .thenComparing(Comparator.comparingDouble(RerankResult::getRerankScore).reversed()));
        return prioritizeExactCodeHits(results, limit);
    }

    private Set<String> tokenize(String text) {
        if (!StringUtils.hasText(text)) {
            return Set.of();
        }
        return new HashSet<>(HybridSearchService.extractSearchTerms(text));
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
