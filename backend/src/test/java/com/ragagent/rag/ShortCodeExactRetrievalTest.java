package com.ragagent.rag;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.output.Response;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * P1-3 短编号精确检索回归测试：
 * 400 条同构编号（P301/P311...）干扰下，P3 / P5 / X900 必须在完整词边界匹配与精确召回补充下进入 TopK 前列，
 * 且在默认 minScore=0.5 与 minScore=0 下 hitCount >= 1；无编号普通查询与无精确命中时行为保持不变。
 */
class ShortCodeExactRetrievalTest {

    private final RerankService rerankService = new RerankService(new ObjectMapper());

    private List<HybridSearchService.RetrievedChunk> simulatedCorpus() {
        List<HybridSearchService.RetrievedChunk> chunks = new ArrayList<>();
        // 近似编号：向量与 p3 子串词法分均偏高，但完整词边界不含独立 P3
        String[] neighbors = {"P301", "P311", "P331", "P341", "P351", "P361", "P371"};
        for (int i = 0; i < neighbors.length; i++) {
            String code = neighbors[i];
            chunks.add(new HybridSearchService.RetrievedChunk(
                    7100L + i, 23L, "产品编号 " + code + " 的负责人为张" + (300 + i) + "，联系方式 1380000" + (300 + i),
                    0.5, 0.62 - i * 0.01, 0.5));
        }
        // 报告中的目标分块 #7150：同时含 P3 与 P5 的真实产品记录（向量分偏低）
        chunks.add(new HybridSearchService.RetrievedChunk(
                7150L, 23L, "产品编号 P3（清音空气净化器），负责人为张3，联系方式 13800000003。同系列 P5 负责人为李5。",
                0.43, 0.37, 0.5));
        return chunks;
    }

    private void assertTargetHit(List<RerankService.RerankResult> ranked, long expectedId, double minScore) {
        long hitCount = ranked.stream().filter(r -> RerankService.RerankResult.isRelevantOrExactCode(r, minScore)).count();
        assertTrue(hitCount >= 1, "minScore=" + minScore + " 时 hitCount 应 >= 1，实际结果=" + summarize(ranked));
        assertTrue(ranked.stream().anyMatch(r -> r.getChunkId() == expectedId && r.isExactCodeHit()),
                "TopK 中应包含精确命中的分块 " + expectedId + "，实际=" + summarize(ranked));
        int targetIdx = -1;
        int firstNonExactIdx = -1;
        for (int i = 0; i < ranked.size(); i++) {
            if (ranked.get(i).getChunkId() == expectedId) targetIdx = i;
            if (!ranked.get(i).isExactCodeHit() && firstNonExactIdx < 0) firstNonExactIdx = i;
        }
        assertTrue(targetIdx >= 0 && (firstNonExactIdx < 0 || targetIdx < firstNonExactIdx),
                "精确命中应排在非精确近似项之前");
    }

    private String summarize(List<RerankService.RerankResult> ranked) {
        StringBuilder sb = new StringBuilder();
        for (RerankService.RerankResult r : ranked) {
            sb.append(r.getChunkId()).append(':').append(String.format("%.3f", r.getRerankScore()))
                    .append(r.isExactCodeHit() ? "(E)" : "").append(' ');
        }
        return sb.toString();
    }

    @Test
    void p3ShortCodeShouldRankFirstAndPassThresholdAtDefaultAndZeroMinScore() {
        for (String query : List.of("P3 的负责人是谁？", "P3 产品的负责人是谁？联系方式是什么？")) {
            for (double minScore : new double[]{0.5, 0.0}) {
                List<RerankService.RerankResult> out = rerankService.rerank(query, simulatedCorpus(), 5);
                assertEquals(5, out.size());
                assertEquals(7150L, out.get(0).getChunkId(), query + " minScore=" + minScore);
                assertTargetHit(out, 7150L, minScore);
            }
        }
    }

    @Test
    void p5AndX900ShouldAlsoHitExactOnly() {
        List<RerankService.RerankResult> p5 = rerankService.rerank("P5 的负责人是谁？", simulatedCorpus(), 5);
        assertTargetHit(p5, 7150L, 0.5);
        assertEquals(7150L, p5.get(0).getChunkId());

        List<HybridSearchService.RetrievedChunk> x900Corpus = new ArrayList<>(simulatedCorpus());
        x900Corpus.add(new HybridSearchService.RetrievedChunk(
                8001L, 23L, "型号 X900 的负责人为王九，参数详见附录。", 0.1, null, null));
        for (double minScore : new double[]{0.5, 0.0}) {
            List<RerankService.RerankResult> x900 = rerankService.rerank("X900 负责人", x900Corpus, 5, 0.5);
            assertEquals(8001L, x900.get(0).getChunkId());
            assertTrue(RerankService.RerankResult.isRelevantOrExactCode(x900.get(0), minScore));
        }

        // P3 绝不把 P301 误判为精确命中
        assertFalse(RerankService.matchesExactCode("产品编号 P301 的负责人", List.of("P3")));
        assertFalse(RerankService.matchesExactCode("型号P301参数", List.of("P3")));
        assertTrue(RerankService.matchesExactCode("编号P3的负责人", List.of("P3")));
        assertTrue(RerankService.matchesExactCode("p3，负责人", List.of("P3")));
    }

    @Test
    void nonCodeQueryAndNoExactMatchShouldNotChangeBehavior() {
        List<HybridSearchService.RetrievedChunk> chunks = simulatedCorpus();
        List<RerankService.RerankResult> normal = rerankService.rerank("负责人的联系方式是什么", chunks, 5);
        assertTrue(normal.stream().noneMatch(RerankService.RerankResult::isExactCodeHit));
        // 无精确命中编号时按原融合分排序，不做分数下限抬升
        List<RerankService.RerankResult> missingCode = rerankService.rerank("Z999 的负责人是谁？", chunks, 5);
        assertTrue(missingCode.stream().noneMatch(RerankService.RerankResult::isExactCodeHit));
        double prev = Double.MAX_VALUE;
        for (RerankService.RerankResult r : missingCode) {
            assertTrue(r.getRerankScore() <= prev + 1e-9);
            prev = r.getRerankScore();
        }
        // 完全不存在的编号 P9999：零精确命中，默认阈值下零召回（不可因含 P/数字而模糊加分误召回）。
        // 候选池为常规语义相近但非精确编号命中的分块（向量 ~0.42，无 p9999 词元）。
        List<HybridSearchService.RetrievedChunk> p9999Corpus = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            p9999Corpus.add(new HybridSearchService.RetrievedChunk(
                    9000L + i, 23L, "产品编号 P30" + i + " 的负责人为值班员" + i + "，办公地点在科技园。",
                    0.4, 0.42 - i * 0.01, 0.3));
        }
        List<RerankService.RerankResult> nonExistent = rerankService.rerank("P9999 的负责人是谁？", p9999Corpus, 5);
        assertTrue(nonExistent.stream().noneMatch(RerankService.RerankResult::isExactCodeHit));
        long nonExistentHits = nonExistent.stream()
                .filter(r -> RerankService.RerankResult.isRelevantOrExactCode(r, 0.5)).count();
        assertEquals(0L, nonExistentHits, "P9999 不存在编号在 minScore=0.5 下应零命中");

        assertTrue(HybridSearchService.extractExactCodes("普通保修政策咨询 python 3").isEmpty());
        assertEquals(List.of("P3"), HybridSearchService.extractExactCodes("P3 的负责人是谁？"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void hybridSearchShouldSupplementExactCodeCandidateOutsideVectorTopNWithTenantIsolation() {
        EmbeddingModel embeddingModel = mock(EmbeddingModel.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(embeddingModel.embed(anyString())).thenReturn(Response.from(Embedding.from(new float[]{0.1f, 0.2f})));

        // 向量通道只返回 P301/P311 等近似块，精确块 7150 完全靠词法代号通道补充
        List<HybridSearchService.VectorHit> vectorHits = List.of(
                new HybridSearchService.VectorHit(1L, 0.71), new HybridSearchService.VectorHit(2L, 0.69));

        doAnswer(inv -> {
            Object[] raw = inv.getArguments();
            String sql = (String) raw[0];
            // 跳过 sql 与 rowMapper，提取其余绑定参数（兼容 Mockito varargs 展开或打包为 Object[]）
            List<Object> bindParams = new ArrayList<>();
            for (int i = 1; i < raw.length; i++) {
                Object a = raw[i];
                if (a instanceof RowMapper) continue;
                if (a instanceof Object[] arr) {
                    for (Object o : arr) bindParams.add(o);
                } else {
                    bindParams.add(a);
                }
            }
            if (sql.contains("content ~*")) {
                assertEquals(23L, bindParams.get(0));
                assertEquals(7L, bindParams.get(1), "词法代号通道必须绑定 tenant_id");
                assertEquals("(^|[^A-Za-z0-9])P3($|[^A-Za-z0-9])", bindParams.get(2));
                return List.of(7150L);
            }
            if (sql.contains("c.id IN")) {
                int n = bindParams.size() - 1;
                assertEquals(7L, bindParams.get(n), "内容查询必须绑定 tenant_id");
                List<HybridSearchService.RetrievedChunk> rows = new ArrayList<>();
                for (int i = 0; i < n; i++) {
                    long id = ((Number) bindParams.get(i)).longValue();
                    String content = id == 7150L ? "产品编号 P3，负责人为张3" : "产品编号 P301，负责人为甲";
                    rows.add(new HybridSearchService.RetrievedChunk(id, 23L, content, 0.01));
                }
                return rows;
            }
            if (sql.contains("ORDER BY embedding")) return vectorHits;
            if (sql.contains("content_tsv")) return List.of(1L, 2L);
            return List.of();
        }).when(jdbc).query(anyString(), any(RowMapper.class), any(Object[].class));

        HybridSearchService service = new HybridSearchService(embeddingModel, jdbc);
        List<HybridSearchService.RetrievedChunk> candidates = service.search(23L, 7L, "P3 的负责人是谁？", 10);
        assertTrue(candidates.stream().anyMatch(c -> c.getChunkId() == 7150L),
                "向量 TopN 未命中的 P3 分块应通过独立词法通道进入候选");

        // 打通 HybridSearch -> Rerank 全链路
        List<RerankService.RerankResult> ranked = rerankService.rerank("P3 的负责人是谁？", candidates, 5);
        assertEquals(7150L, ranked.get(0).getChunkId());
        assertTargetHit(ranked, 7150L, 0.5);
    }
}
