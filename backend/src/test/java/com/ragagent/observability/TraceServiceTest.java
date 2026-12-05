package com.ragagent.observability;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TraceServiceTest {

    @Mock
    private RagTraceMapper traceMapper;
    @Mock
    private JdbcTemplate jdbcTemplate;

    private TraceService traceService;

    @BeforeEach
    void setUp() {
        traceService = new TraceService(traceMapper, jdbcTemplate, new ObjectMapper());
    }

    @Test
    void recordTrace_shouldSerializeJsonAndInsertViaJdbcTemplate() {
        traceService.recordTrace(
                1L, 2L, 3L, 4L,
                "什么是RAG?",
                List.of(101L, 102L),
                List.of(Map.of("chunkId", 101L, "score", 0.92)),
                150L,
                320
        );

        verify(jdbcTemplate).update(
                contains("INSERT INTO rag_trace"),
                eq(1L), eq(2L), eq(3L), eq(4L),
                eq("什么是RAG?"),
                eq("[101,102]"),
                argThat((String json) -> {
                    try {
                        var node = new ObjectMapper().readTree(json);
                        return node.isArray() && node.size() == 1
                                && node.get(0).get("chunkId").asLong() == 101L
                                && Math.abs(node.get(0).get("score").asDouble() - 0.92) < 1e-6;
                    } catch (Exception e) {
                        return false;
                    }
                }),
                eq(150L),
                eq(320)
        );
    }

    @Test
    void listTraces_shouldQueryMapperAndReturnResults() {
        RagTrace trace = new RagTrace();
        trace.setId(1L);
        trace.setTenantId(1L);
        trace.setQuery("test query");

        when(traceMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of(trace));

        List<RagTrace> traces = traceService.listTraces(1L, 20);
        assertEquals(1, traces.size());
        assertEquals("test query", traces.get(0).getQuery());
        verify(traceMapper).selectList(any(LambdaQueryWrapper.class));
    }
}
