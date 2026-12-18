package com.ragagent.kb;

import com.ragagent.common.BizException;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;

class DocumentParserServiceTest {

    private final DocumentParserService parser = new DocumentParserService();

    @Test
    void parseMarkdown_shouldNormalizeWhitespace() throws Exception {
        String md = "# 标题\r\n\r\n\r\n正文内容  ";
        String parsed = parser.parseStream(new ByteArrayInputStream(md.getBytes(StandardCharsets.UTF_8)), "md");
        assertEquals("# 标题\n\n正文内容", parsed);
    }

    @Test
    void parseDocx_shouldExtractParagraphText() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (XWPFDocument doc = new XWPFDocument()) {
            doc.createParagraph().createRun().setText("企业知识库测试段落");
            doc.write(out);
        }
        String parsed = parser.parseStream(new ByteArrayInputStream(out.toByteArray()), "docx");
        assertTrue(parsed.contains("企业知识库测试段落"));
    }

    @Test
    void parseUnsupported_shouldThrowBizException() {
        assertThrows(BizException.class, () ->
                parser.parseStream(new ByteArrayInputStream(new byte[]{1, 2}), "exe"));
    }

    /** P3-11 回归：损坏/加密 PDF 必须给出可读原因（不会把异常堆栈直接抛给用户） */
    @Test
    void parseCorruptPdf_shouldThrowReadableBizException() {
        byte[] corrupt = "%PDF-1.4 not-a-real-pdf".getBytes(StandardCharsets.UTF_8);
        BizException ex = assertThrows(BizException.class, () ->
                parser.parseStream(new ByteArrayInputStream(corrupt), "pdf"));
        assertTrue(ex.getMessage().contains("PDF"), ex.getMessage());
        assertTrue(ex.getMessage().contains("损坏") || ex.getMessage().contains("加密"), ex.getMessage());
    }

    /** P0-2 回归：PDF 提取文本中的 NUL 字节必须被清洗，否则 Postgres 拒绝写入（invalid byte sequence 0x00） */
    @Test
    void parseStream_shouldStripNulAndControlCharacters() throws Exception {
        String dirty = "清音P3\u0000颗粒物CADR\u0001数据\u0002\n第二行\u001F文本";
        String parsed = parser.parseStream(new ByteArrayInputStream(dirty.getBytes(StandardCharsets.UTF_8)), "txt");
        assertFalse(parsed.contains("\u0000"));
        assertFalse(parsed.chars().anyMatch(c -> c < 0x20 && c != '\n' && c != '\r' && c != '\t'));
        assertTrue(parsed.contains("清音P3颗粒物CADR数据"));
        assertTrue(parsed.contains("第二行文本"));
    }
}
