package com.ragagent.rag;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class RerankServiceTest {

    private RerankService rerankService;

    @BeforeEach
    void setUp() {
        rerankService = new RerankService(new ObjectMapper());
    }

    @Test
    void rerank_shouldReturnEmptyWhenChunksNullOrEmpty() {
        assertTrue(rerankService.rerank("query", null, 3).isEmpty());
        assertTrue(rerankService.rerank("query", List.of(), 3).isEmpty());
    }

    @Test
    void rerank_shouldUseLexicalFallbackAndTruncateToTopK() {
        List<HybridSearchService.RetrievedChunk> chunks = List.of(
                new RetrievedChunkBuilder(1L, 10L, "unrelated weather forecast", 0.80, 0.30).build(),
                new RetrievedChunkBuilder(2L, 10L, "spring boot guide", 0.60, 0.40).build(),
                new RetrievedChunkBuilder(3L, 10L, "rag architecture with spring boot and pgvector", 0.75, 0.50).build()
        );

        List<RerankService.RerankResult> results = rerankService.rerank("spring boot rag", chunks, 2);

        assertEquals(2, results.size());
        // 新词法兜底：融合分 = 0.5 * 向量余弦 + 0.5 * 词法重叠
        // chunk 3: 0.5*0.50 + 0.5*1.0 = 0.75；chunk 2: 0.5*0.40 + 0.5*(2/3) ≈ 0.533；chunk 1: 0.5*0.30 + 0 = 0.15
        assertEquals(3L, results.get(0).getChunkId());
        assertEquals(2L, results.get(1).getChunkId());
        assertTrue(results.get(0).getRerankScore() > results.get(1).getRerankScore());
    }

    /**
     * P0-1 回归：中文查询经 CJK bigram 分词后，答案原文在库中的分块必须拿到显著高于阈值的分数，
     * 不再出现「融合分 ~0.01 被阈值 0.05 全量过滤」导致 RAG 主链路全部未命中。
     */
    @Test
    void rerank_chineseQuery_shouldProduceScoreWellAboveThreshold() {
        List<HybridSearchService.RetrievedChunk> chunks = List.of(
                new RetrievedChunkBuilder(1L, 10L, "清音P3空气净化器的颗粒物CADR为400m³/h，CCM等级为P4。", 0.90, 0.4771).build(),
                new RetrievedChunkBuilder(2L, 10L, "本产品质保期为两年，支持全国联保服务。", 0.10, 0.3200).build()
        );

        List<RerankService.RerankResult> results = rerankService.rerank("清音P3的颗粒物CADR是多少", chunks, 2);

        assertEquals(1L, results.get(0).getChunkId());
        // 命中分块分数应远高于 0.2 的相关性阈值
        assertTrue(results.get(0).getRerankScore() >= 0.4,
                "expected rerankScore >= 0.4 but got " + results.get(0).getRerankScore());
        // 不相关分块分数应明显更低
        assertTrue(results.get(1).getRerankScore() < results.get(0).getRerankScore());
    }

    /**
     * v2.8.0 回归（P1-4）：知识库中不存在的提问（如「量子咖啡机 X900」）只可能拿到低相关引用：
     * 融合分约 0.42 低于默认阈值 0.5，且词法重叠为 0 时受绝对相关守卫约束，不得进入引用。
     */
    @Test
    void isRelevant_shouldFilterLowScoreAndZeroOverlapResults() {
        // 未命中：词法重叠 0，向量 0.84 → 融合分 0.42
        RerankService.RerankResult lowScore = new RerankService.RerankResult(
                1L, 10L, "text.md", "完全无关的文档内容", 0.80, 0.42, 0.84, 0.0, 0.42);
        lowScore.setLexicalScore(0.0);
        lowScore.setLexicalFallback(true);
        assertFalse(RerankService.RerankResult.isRelevant(lowScore, 0.5),
                "低于阈值 0.5 的分块不应进入引用");

        // 即使阈值被调低到 0.2，词法重叠 0 且向量相似度 < 0.70 时仍被绝对相关守卫过滤
        RerankService.RerankResult zeroOverlap = new RerankService.RerankResult(
                2L, 10L, "text.md", "弱相关文档", 0.30, 0.30, 0.60, 0.0, 0.30);
        zeroOverlap.setLexicalScore(0.0);
        zeroOverlap.setLexicalFallback(true);
        assertFalse(RerankService.RerankResult.isRelevant(zeroOverlap, 0.2),
                "词法重叠为 0 且向量相似度不足时应被绝对相关守卫过滤");

        // 真正命中：词法重叠 > 0 且分数达标
        RerankService.RerankResult relevant = new RerankService.RerankResult(
                3L, 10L, "text.md", "清音P3 的颗粒物 CADR 为 400", 0.90, 0.62, 0.70, 1.0, 0.62);
        relevant.setLexicalScore(0.5);
        relevant.setLexicalFallback(true);
        assertTrue(RerankService.RerankResult.isRelevant(relevant, 0.5));

        // 外部重排模型给出高分时不做词法守卫（口径不同）
        RerankService.RerankResult external = new RerankService.RerankResult(
                4L, 10L, "text.md", "语义命中", 0.40, 0.88, 0.50, 0.0, 0.88);
        external.setLexicalFallback(false);
        assertTrue(RerankService.RerankResult.isRelevant(external, 0.5));
    }

    /** 便捷构造器：按 HybridSearchService.RetrievedChunk 全参构造填充 fileName 后包装 */
    private static class RetrievedChunkBuilder {
        private final Long chunkId;
        private final Long docId;
        private final String content;
        private final double score;
        private final Double vectorScore;

        RetrievedChunkBuilder(Long chunkId, Long docId, String content, double score, Double vectorScore) {
            this.chunkId = chunkId;
            this.docId = docId;
            this.content = content;
            this.score = score;
            this.vectorScore = vectorScore;
        }

        HybridSearchService.RetrievedChunk build() {
            HybridSearchService.RetrievedChunk c =
                    new HybridSearchService.RetrievedChunk(chunkId, docId, content, score, vectorScore, null);
            c.setFileName("test.md");
            return c;
        }
    }
}
