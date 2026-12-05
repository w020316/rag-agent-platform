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
                new HybridSearchService.RetrievedChunk(1L, 10L, "unrelated weather forecast", 0.80),
                new HybridSearchService.RetrievedChunk(2L, 10L, "spring boot rag architecture guide", 0.60),
                new HybridSearchService.RetrievedChunk(3L, 10L, "rag architecture with spring boot and pgvector", 0.75)
        );

        List<RerankService.RerankResult> results = rerankService.rerank("spring boot rag", chunks, 2);

        assertEquals(2, results.size());
        // chunk 3: 0.65 * 0.75 + 0.35 * 1.0 = 0.4875 + 0.35 = 0.8375
        // chunk 2: 0.65 * 0.60 + 0.35 * 1.0 = 0.39 + 0.35 = 0.74
        // chunk 1: 0.65 * 0.80 + 0.35 * 0.0 = 0.52
        assertEquals(3L, results.get(0).getChunkId());
        assertEquals(2L, results.get(1).getChunkId());
        assertTrue(results.get(0).getRerankScore() > results.get(1).getRerankScore());
    }
}
