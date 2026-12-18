package com.ragagent.kb;

import com.ragagent.common.BizException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

@Service
public class DocumentParserService {

    public String parse(MultipartFile file) throws IOException {
        String name = file.getOriginalFilename() != null ? file.getOriginalFilename() : "untitled.txt";
        String ext = extractExtension(name);
        try {
            return parseStream(file.getInputStream(), ext);
        } catch (BizException e) {
            throw e;
        } catch (IOException e) {
            throw new BizException(400, "文件读取失败或已损坏，无法解析：" + e.getMessage());
        }
    }

    public String parseStream(InputStream in, String ext) throws IOException {
        String raw = switch (ext.toLowerCase(Locale.ROOT)) {
            case "pdf" -> parsePdf(in);
            case "docx" -> parseDocx(in);
            case "txt", "md", "markdown", "csv", "json" -> new String(in.readAllBytes(), StandardCharsets.UTF_8);
            default -> throw new BizException(400, "不支持的文件格式: ." + ext + "（支持 pdf, docx, txt, md, csv, json）");
        };
        return normalize(raw);
    }

    private String parsePdf(InputStream in) throws IOException {
        byte[] bytes = in.readAllBytes();
        if (bytes.length == 0) {
            throw new BizException(400, "PDF 文件为空或已损坏，无法解析，请检查文件后重新上传");
        }
        try (PDDocument doc = Loader.loadPDF(bytes)) {
            if (doc.isEncrypted()) {
                throw new BizException(400, "PDF 文件已加密，无法解析；请解除密码保护后重新上传");
            }
            PDFTextStripper stripper = new PDFTextStripper();
            return stripper.getText(doc);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            // P3-11：损坏/加密 PDF 不再抛出堆栈级异常，转为可读原因（异步索引会写入文档 error_message）
            throw new BizException(400, "PDF 文件损坏或已加密，无法解析；请重新导出 PDF 后上传");
        }
    }

    private String parseDocx(InputStream in) throws IOException {
        try (XWPFDocument doc = new XWPFDocument(in);
             XWPFWordExtractor extractor = new XWPFWordExtractor(doc)) {
            return extractor.getText();
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            throw new BizException(400, "DOCX 文件损坏或格式不受支持，无法解析；请另存为新的 .docx 后上传");
        }
    }

    private String extractExtension(String filename) {
        int idx = filename.lastIndexOf('.');
        if (idx < 0 || idx == filename.length() - 1) {
            return "txt";
        }
        return filename.substring(idx + 1);
    }

    private String normalize(String text) {
        if (text == null) {
            return "";
        }
        return sanitize(text)
                .replace("\r\n", "\n")
                .replaceAll("\n{3,}", "\n\n")
                .trim();
    }

    /**
     * 清洗 PostgreSQL 无法存储的字符：NUL 字节（0x00）会导致
     * 「invalid byte sequence for encoding UTF8: 0x00」写入失败（P0-2），
     * PDF 提取文本常含此类控制字符。保留换行、回车与制表符。
     */
    public static String sanitize(String text) {
        if (text == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == 0x00 || (c < 0x20 && c != '\n' && c != '\r' && c != '\t')) {
                continue;
            }
            sb.append(c);
        }
        // 兜底：防御 \u0000 的 UTF-16 代理形式之外的特殊 Unicode（如 \uFFFE/\uFFFF）
        return sb.toString().replace("\uFEFF", "").replace("\uFFFE", "").replace("\uFFFF", "");
    }
}
