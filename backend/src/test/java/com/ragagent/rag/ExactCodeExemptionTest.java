package com.ragagent.rag;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ExactCodeExemptionTest {

    private final RerankService rerankService = new RerankService(new ObjectMapper());

    private RerankService.RerankResult result(long id, double score, Double vector, double lexical,
                                              boolean fallback, boolean exactCode, String content) {
        RerankService.RerankResult r = new RerankService.RerankResult(
                id, 1L, "doc.md", content, 0.5, score, vector, 0.0, score);
        r.setLexicalScore(lexical);
        r.setLexicalFallback(fallback);
        r.setExactCodeHit(exactCode);
        return r;
    }

    @Test
    void extractExactCodesShouldCatchModelsAndRejectPlainWords() {
        List<String> codes = HybridSearchService.extractExactCodes("型号POLAR-771参数与 ERR500 怎么处理？普通问题");
        assertTrue(codes.contains("POLAR-771"));
        assertTrue(codes.contains("ERR500"));
        assertTrue(HybridSearchService.extractExactCodes("普通保修政策咨询").isEmpty());
        assertTrue(HybridSearchService.extractExactCodes("python programming guide").isEmpty());
    }

    @Test
    void isRelevantOrExactCodeShouldExemptThresholdButRejectPureNoise() {
        RerankService.RerankResult codeLow = result(1L, 0.33, 0.42, 0.4, false, true, "POLAR-771 故障说明");
        assertFalse(RerankService.RerankResult.isRelevant(codeLow, 0.5));
        assertTrue(RerankService.RerankResult.isRelevantOrExactCode(codeLow, 0.5));

        // 向量分极低（纯代号补充召回但语义噪声）仍拦截
        RerankService.RerankResult noise = result(2L, 0.1, 0.1, 0.1, false, true, "POLAR-771 只在页脚出现");
        assertFalse(RerankService.RerankResult.isRelevantOrExactCode(noise, 0.5));

        // 非代号普通低分不受豁免
        RerankService.RerankResult normalLow = result(3L, 0.33, 0.4, 0.4, false, false, "普通文档");
        assertFalse(RerankService.RerankResult.isRelevantOrExactCode(normalLow, 0.5));

        // minScore=0 显式关闭阈值时，绝对相关守卫也放行
        RerankService.RerankResult zeroOverlap = result(4L, 0.0, 0.1, 0.0, true, false, "无关内容");
        assertFalse(RerankService.RerankResult.isRelevant(zeroOverlap, 0.5));
        assertTrue(RerankService.RerankResult.isRelevant(zeroOverlap, 0.0));
    }

    @Test
    void rerankAndPrioritizeShouldKeepExactCodeInsideTopK() {
        HybridSearchService.RetrievedChunk high = new HybridSearchService.RetrievedChunk(
                1L, 10L, "其他无关文本内容 alpha beta gamma delta", 0.9, 0.95, null);
        HybridSearchService.RetrievedChunk mid = new HybridSearchService.RetrievedChunk(
                2L, 10L, "普通语义相近段落 beta gamma", 0.8, 0.85, null);
        HybridSearchService.RetrievedChunk codeChunk = new HybridSearchService.RetrievedChunk(
                3L, 10L, "POLAR-771 型号专用排查手册", 0.4, 0.30, null);

        List<RerankService.RerankResult> out = rerankService.rerank(
                "POLAR-771 如何排查", List.of(high, mid, codeChunk), 2);
        assertEquals(2, out.size());
        assertTrue(out.stream().anyMatch(RerankService.RerankResult::isExactCodeHit));
        assertEquals(3L, out.get(0).getChunkId());

        // prioritizeExactCodeHits 直接验证不超过 limit 且代号块排前
        List<RerankService.RerankResult> manual = List.of(
                result(10L, 0.9, 0.9, 0.9, false, false, "a"),
                result(11L, 0.8, 0.8, 0.8, false, false, "b"),
                result(12L, 0.3, 0.5, 0.1, false, true, "POLAR-771"));
        List<RerankService.RerankResult> prioritized = RerankService.prioritizeExactCodeHits(manual, 2);
        assertEquals(2, prioritized.size());
        assertEquals(12L, prioritized.get(0).getChunkId());
    }
}
