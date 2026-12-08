package com.ragagent.rag;

import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.output.Response;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class HybridSearchServiceTest {

    @Mock
    private EmbeddingModel embeddingModel;
    @Mock
    private JdbcTemplate jdbcTemplate;

    @Test
    void search_shouldFuseVectorAndFtsResultsWithRrf() {
        HybridSearchService service = new HybridSearchService(embeddingModel, jdbcTemplate);
        when(embeddingModel.embed("test query")).thenReturn(Response.from(Embedding.from(new float[]{0.1f, 0.2f})));

        doReturn(List.of(new HybridSearchService.VectorHit(101L, 0.55), new HybridSearchService.VectorHit(102L, 0.45))).when(jdbcTemplate)
                .query(contains("ORDER BY embedding"), any(RowMapper.class), any(Object[].class));
        doReturn(List.of(102L, 103L)).when(jdbcTemplate)
                .query(contains("content_tsv"), any(RowMapper.class), any(Object[].class));
        doReturn(new java.util.ArrayList<>(List.of(
                new HybridSearchService.RetrievedChunk(101L, 1L, "chunk 101", 1.0 / 61),
                new HybridSearchService.RetrievedChunk(102L, 1L, "chunk 102", 1.0 / 62 + 1.0 / 61),
                new HybridSearchService.RetrievedChunk(103L, 1L, "chunk 103", 1.0 / 62)
        ))).when(jdbcTemplate).query(contains("c.id IN"), any(RowMapper.class), any(Object[].class));

        List<HybridSearchService.RetrievedChunk> results = service.search(10L, 1L, "test query", 5);
        assertEquals(3, results.size());
        assertEquals(102L, results.get(0).getChunkId());
    }
}
