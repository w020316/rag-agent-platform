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

    /** M-6 回归：Markdown 表格必须整体保留在同一个分块中，不得在表格行中间截断 */
    @Test
    void splitText_shouldKeepMarkdownTableIntact() {
        String table = "| 型号 | CADR |\n| --- | --- |\n| 清音P3 | 400 |\n| 清音P4 | 600 |";
        String filler = "这是一段较长的说明文字。".repeat(40);
        String text = filler + "\n\n" + table;
        List<String> chunks = ingestService.splitText(text, 500, 80);
        // 表格所在分块必须包含完整的表头与所有数据行
        String tableChunk = chunks.stream().filter(c -> c.contains("| 型号 | CADR |")).findFirst().orElseThrow();
        assertTrue(tableChunk.contains("| 清音P3 | 400 |"));
        assertTrue(tableChunk.contains("| 清音P4 | 600 |"));
    }

    /** M-6 回归：段落之间不产生重叠内容（旧行为会在相邻分块重复同一片段） */
    @Test
    void splitText_shouldNotDuplicateContentAcrossChunkBoundaries() {
        String para1 = "第一段落内容甲乙丙丁".repeat(30);
        String para2 = "第二段落内容戊己庚辛".repeat(30);
        List<String> chunks = ingestService.splitText(para1 + "\n\n" + para2, 500, 80);
        assertTrue(chunks.size() >= 2);
        for (String chunk : chunks) {
            // 任何分块都不应同时包含两个段落的内容（重叠导致的串块）
            assertFalse(chunk.contains("第一段落内容") && chunk.contains("第二段落内容"),
                    "chunk 应只包含单一段落内容，不得因 overlap 重复串块");
        }
    }
}
