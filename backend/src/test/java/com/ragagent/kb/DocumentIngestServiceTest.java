package com.ragagent.kb;

import dev.langchain4j.model.embedding.EmbeddingModel;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

@ExtendWith(MockitoExtension.class)
class DocumentIngestServiceTest {

    @Mock
    private KbDocumentMapper documentMapper;
    @Mock
    private EmbeddingModel embeddingModel;
    @Mock
    private JdbcTemplate jdbcTemplate;

    @InjectMocks
    private DocumentIngestService ingestService;

    @Test
    void splitText_shouldSplitWithOverlap() {
        String text = "1234567890";
        List<String> chunks = ingestService.splitText(text, 4, 1);
        assertEquals(List.of("1234", "4567", "7890"), chunks);
    }

    @Test
    void splitText_shouldReturnEmptyForBlankInput() {
        assertTrue(ingestService.splitText("   ", 100, 10).isEmpty());
        assertTrue(ingestService.splitText(null, 100, 10).isEmpty());
    }

    @Test
    void splitText_shouldThrowWhenOverlapInvalid() {
        assertThrows(IllegalArgumentException.class, () -> ingestService.splitText("abc", 4, 4));
        assertThrows(IllegalArgumentException.class, () -> ingestService.splitText("abc", 0, 0));
    }
}
