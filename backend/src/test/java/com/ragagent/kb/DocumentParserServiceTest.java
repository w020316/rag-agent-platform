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
}
