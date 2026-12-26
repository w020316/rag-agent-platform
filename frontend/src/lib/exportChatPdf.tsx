"use client";

import React from "react";
import { createRoot } from "react-dom/client";
import type { Citation } from "./api";
import { MarkdownView } from "../components/MarkdownView";
import { formatDateTime, localDateStamp, localTimezoneLabel } from "./time";

export type PdfTemplate = "simple" | "formal";
export type CitationAppendixMode = "summary" | "full" | "none";

export interface ExportPdfMessage {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  createdAt?: string;
}

export interface ExportPdfOptions {
  title: string;
  kbName?: string;
  messages: ExportPdfMessage[];
  template?: PdfTemplate;
  headerText?: string;
  showWatermark?: boolean;
  citationMode?: CitationAppendixMode;
  lang?: "zh" | "en";
  /** 文件名（不含扩展名） */
  fileBase?: string;
  onProgress?: (percent: number, stage?: string) => void;
}

export interface ExportPdfResult {
  filename: string;
  pageCount: number;
  blob: Blob;
  truncated?: boolean;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** 用浏览器原生 Canvas 2D 绘制文字图片（支持中文，避免 jsPDF 内置字体不支持中文导致乱码） */
function makeTextCanvas(
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
  width: number,
  height: number
): string {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

function ExportDocument({ opts, exportedAtLabel }: { opts: ExportPdfOptions; exportedAtLabel: string }) {
  const isEn = opts.lang === "en";
  const formal = opts.template === "formal";
  const citationMode = opts.citationMode ?? "summary";
  const appendixItems: { fileName: string; chunkLabel: string; content: string; score?: number }[] = [];
  const seen = new Set<string>();
  opts.messages.forEach((m) => {
    if (m.role !== "assistant" || !m.citations) return;
    m.citations.forEach((c) => {
      const fileName = c.fileName || `${isEn ? "Document" : "文档"} #${c.docId}`;
      const chunkNo = c.chunkIndex != null ? c.chunkIndex + 1 : c.chunkId;
      const chunkLabel = isEn ? `Chunk #${chunkNo}` : `分块 #${chunkNo}`;
      const key = `${c.docId}-${c.chunkId}-${c.content.slice(0, 40)}`;
      if (!seen.has(key)) {
        seen.add(key);
        appendixItems.push({ fileName, chunkLabel, content: c.content, score: c.score });
      }
    });
  });

  return (
    <div
      data-pdf-root="true"
      style={{
        width: "100%",
        backgroundColor: "#ffffff",
        color: "#111827",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        fontSize: "13px",
        lineHeight: 1.65,
      }}
    >
      {/* 标题与元信息块 */}
      <div
        data-pdf-block="true"
        style={{
          paddingBottom: formal ? "18px" : "14px",
          marginBottom: "16px",
          borderBottom: formal ? "2px solid #1e3a8a" : "1px solid #e5e7eb",
        }}
      >
        <div style={{ fontSize: formal ? "24px" : "20px", fontWeight: 700, color: "#0f172a", letterSpacing: "0.01em" }}>
          {opts.title}
        </div>
        <div style={{ marginTop: "8px", fontSize: "11px", color: "#475569" }}>
          {isEn
            ? `Exported at ${exportedAtLabel} (${localTimezoneLabel()}) · ${opts.messages.length} messages`
            : `导出时间：${exportedAtLabel}（${localTimezoneLabel()}） · 共 ${opts.messages.length} 条消息`}
          {opts.kbName ? ` · ${isEn ? "Knowledge base" : "知识库"}：${opts.kbName}` : ""}
          {" · NexusRAG"}
        </div>
        {formal && (
          <div style={{ marginTop: "6px", fontSize: "11px", color: "#1d4ed8", fontWeight: 600 }}>
            {isEn ? "NexusRAG Enterprise Knowledge Assistant — Conversation Export" : "NexusRAG 企业知识库智能问答 · 会话归档文档"}
          </div>
        )}
      </div>

      {opts.messages.map((m, idx) => {
        const isUser = m.role === "user";
        return (
          <div
            key={`msg-${idx}`}
            data-pdf-block="true"
            style={{
              marginBottom: formal ? "14px" : "12px",
              padding: formal ? "14px 16px" : "12px 14px",
              borderRadius: formal ? "4px" : "12px",
              border: isUser ? "1px solid #bfdbfe" : formal ? "1px solid #cbd5e1" : "1px solid #e2e8f0",
              borderLeft: isUser ? "4px solid #2563eb" : formal ? "4px solid #334155" : "1px solid #e2e8f0",
              backgroundColor: isUser ? "#f0f7ff" : "#ffffff",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "8px",
                fontSize: "11px",
                fontWeight: 700,
                color: isUser ? "#1d4ed8" : "#334155",
              }}
            >
              <span>{isUser ? (isEn ? "User" : "用户") : isEn ? "Nexus Assistant" : "Nexus 助手"}</span>
              {m.createdAt && (
                <span style={{ fontWeight: 400, color: "#64748b", fontSize: "10px" }}>{formatDateTime(m.createdAt)}</span>
              )}
            </div>
            <div className="pdf-md-body" style={{ color: "#111827", wordBreak: "break-word" }}>
              {isUser ? (
                <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>
              ) : (
                <MarkdownView content={m.content} />
              )}
            </div>
          </div>
        );
      })}

      {citationMode !== "none" && appendixItems.length > 0 && (
        <div
          data-pdf-block="true"
          style={{
            marginTop: "20px",
            paddingTop: "14px",
            borderTop: "2px solid #e2e8f0",
          }}
        >
          <div style={{ fontSize: "15px", fontWeight: 700, color: "#0f172a", marginBottom: "8px" }}>
            {isEn ? `Appendix: References (${appendixItems.length})` : `附录：引用来源清单（共 ${appendixItems.length} 项）`}
          </div>
          <div style={{ fontSize: "11px", color: "#64748b" }}>
            {citationMode === "summary"
              ? isEn
                ? "Summary mode: file names and chunk numbers only. Enable full citation content for detailed excerpts."
                : "精简模式仅列出文件名与分块序号；如需分块原文可在导出选项中选择“完整引用内容”。"
              : isEn
                ? "Full citation excerpts are included below."
                : "以下为引用分块的完整原文内容。"}
          </div>
        </div>
      )}
      {citationMode !== "none" &&
        appendixItems.map((item, i) => (
          <div
            key={`cite-${i}`}
            data-pdf-block="true"
            style={{
              marginBottom: "8px",
              padding: "8px 12px",
              borderRadius: "8px",
              backgroundColor: "#f8fafc",
              border: "1px solid #e2e8f0",
              fontSize: "11px",
            }}
          >
            <div style={{ fontWeight: 600, color: "#1e293b" }}>
              [{i + 1}] {item.fileName} · {item.chunkLabel}
              {item.score != null ? ` · ${isEn ? "Score" : "相关度"} ${item.score.toFixed(4)}` : ""}
            </div>
            {citationMode === "full" && (
              <div style={{ marginTop: "4px", color: "#334155" }}>
                <MarkdownView content={item.content} />
              </div>
            )}
          </div>
        ))}
    </div>
  );
}

/** 导出/预览共用的附加样式：覆盖 MarkdownView 在暗色系统下的颜色，保证白纸黑字可读 */
const EXPORT_CSS = `
.pdf-md-body h1, .pdf-md-body h2, .pdf-md-body h3, .pdf-md-body h4 { color: #0f172a !important; margin: 10px 0 6px; font-weight: 700; }
.pdf-md-body h1 { font-size: 18px; } .pdf-md-body h2 { font-size: 16px; } .pdf-md-body h3 { font-size: 14px; }
.pdf-md-body p { color: #111827 !important; margin: 6px 0; }
.pdf-md-body li { color: #1f2937 !important; }
.pdf-md-body strong { color: #0f172a !important; }
.pdf-md-body pre { background-color: #f1f5f9 !important; color: #0f172a !important; border: 1px solid #e2e8f0; }
.pdf-md-body code { color: #0f172a; }
.pdf-md-body table { border-color: #cbd5e1 !important; }
.pdf-md-body th, .pdf-md-body td { border-color: #cbd5e1 !important; color: #1e293b !important; }
.pdf-md-body th { background-color: #f1f5f9 !important; }
.pdf-md-body button { display: none !important; }
`;

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

/**
 * 生成真实 PDF 文件（A4 分页，Markdown 渲染为富文本后切片）并触发浏览器下载。
 * 动态引入 jspdf 与 html2canvas-pro（支持 Tailwind v4 oklch），避免增加首屏体积。
 */
export async function exportChatPdf(opts: ExportPdfOptions): Promise<ExportPdfResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("当前环境不支持导出 PDF");
  }
  const MAX_PAGES = 60;
  opts.onProgress?.(5, "loading");
  const [{ jsPDF }, html2canvasModule] = await Promise.all([import("jspdf"), import("html2canvas-pro")]);
  const html2canvas = html2canvasModule.default;

  const isEn = opts.lang === "en";
  const template = opts.template ?? "simple";
  const exportedAtLabel = formatDateTime(new Date().toISOString()) || new Date().toLocaleString();

  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-12000px";
  host.style.top = "0";
  host.style.width = template === "formal" ? "820px" : "840px";
  host.style.backgroundColor = "#ffffff";
  host.style.color = "#111827";
  host.style.zIndex = "-1";
  host.style.pointerEvents = "none";
  host.setAttribute("aria-hidden", "true");

  const styleTag = document.createElement("style");
  styleTag.textContent = EXPORT_CSS;
  host.appendChild(styleTag);
  const mountNode = document.createElement("div");
  host.appendChild(mountNode);
  document.body.appendChild(host);

  const root = createRoot(mountNode);
  let disposed = false;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    try {
      root.unmount();
    } catch {
      // 忽略卸载阶段异常
    }
    host.remove();
  };

  try {
    root.render(React.createElement(ExportDocument, { opts, exportedAtLabel }));
    if (document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // 字体检测失败不阻塞导出
      }
    }
    await nextFrame();
    await new Promise((r) => setTimeout(r, 120));

    const blocks = Array.from(host.querySelectorAll<HTMLElement>("[data-pdf-block]"));
    opts.onProgress?.(15, "render");

    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    const pageW = 210;
    const pageH = 297;
    const marginX = template === "formal" ? 16 : 12;
    const marginTop = 20;
    const marginBottom = 18;
    const contentWidthMm = pageW - marginX * 2;
    const usablePageHeightMm = pageH - marginTop - marginBottom;

    let pageCount = 1;
    let cursorY = marginTop;
    let completedBlocks = 0;

    let reachedMaxPages = false;
    const startNewPage = () => {
      if (pageCount >= MAX_PAGES) {
        reachedMaxPages = true;
        return false;
      }
      pdf.addPage();
      pageCount += 1;
      cursorY = marginTop;
      return true;
    };

    for (const block of blocks) {
      if (reachedMaxPages || pageCount >= MAX_PAGES) break;
      const canvas = await html2canvas(block, {
        scale: 1.8,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
        windowWidth: 1280,
      });
      const imgHeightMm = (canvas.height * contentWidthMm) / canvas.width;
      completedBlocks += 1;
      opts.onProgress?.(15 + Math.round((completedBlocks / Math.max(1, blocks.length)) * 75), "paginate");

      if (imgHeightMm > usablePageHeightMm) {
        // 单个超长块跨页切片
        let offsetPx = 0;
        let firstSlice = true;
        const totalSlices = Math.ceil(canvas.height / (canvas.width * (usablePageHeightMm / contentWidthMm)));
        let sliceIdx = 0;
        while (offsetPx < canvas.height) {
          const sliceHeightMm = Math.min(usablePageHeightMm, imgHeightMm - (offsetPx / canvas.width) * contentWidthMm);
          const sliceHeightPx = Math.max(1, Math.min(canvas.height - offsetPx, Math.round(canvas.width * (sliceHeightMm / contentWidthMm))));
          const sliceCanvas = document.createElement("canvas");
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = sliceHeightPx;
          const ctx = sliceCanvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            ctx.drawImage(canvas, 0, offsetPx, canvas.width, sliceHeightPx, 0, 0, canvas.width, sliceHeightPx);
          }
          if (!firstSlice) {
            if (!startNewPage()) break;
          } else if (cursorY > marginTop + 1) {
            if (!startNewPage()) break;
          }
          pdf.addImage(sliceCanvas.toDataURL("image/jpeg", 0.95), "JPEG", marginX, cursorY, contentWidthMm, sliceHeightMm);
          cursorY += sliceHeightMm;
          offsetPx += sliceHeightPx;
          firstSlice = false;
          sliceIdx += 1;
          if (sliceIdx > totalSlices + 2) break;
        }
        cursorY += 3;
        if (cursorY > pageH - marginBottom) startNewPage();
        continue;
      }

      if (cursorY + imgHeightMm > pageH - marginBottom) {
        if (!startNewPage()) break;
      }
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", marginX, cursorY, contentWidthMm, imgHeightMm);
      cursorY += imgHeightMm + (template === "formal" ? 4 : 3);
    }

    // 页眉、页脚、页码与水印
    const headerLeft = (opts.headerText ?? opts.title).trim() || opts.title;
    const headerCanvas = makeTextCanvas(
      (ctx, w, h) => {
        ctx.fillStyle = "#64748b";
        ctx.font = "500 24px -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif";
        ctx.textBaseline = "middle";
        const maxW = w * 0.72;
        let text = headerLeft;
        while (ctx.measureText(text).width > maxW && text.length > 4) text = text.slice(0, -2);
        if (text !== headerLeft) text = `${text.slice(0, -1)}…`;
        ctx.fillText(text, 0, h / 2);
        ctx.textAlign = "right";
        ctx.fillText("NexusRAG", w, h / 2);
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, h - 3);
        ctx.lineTo(w, h - 3);
        ctx.stroke();
      },
      contentWidthMm * 6,
      54
    );

    const footerLabel = isEn
      ? `Exported ${exportedAtLabel}`
      : `导出时间 ${exportedAtLabel}（${localTimezoneLabel()}）`;
    const footerCanvas = makeTextCanvas(
      (ctx, w, h) => {
        ctx.fillStyle = "#94a3b8";
        ctx.font = "400 20px -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText(footerLabel, 0, h / 2);
      },
      contentWidthMm * 5,
      36
    );

    const watermarkData = opts.showWatermark
      ? makeTextCanvas(
          (ctx, w, h) => {
            ctx.save();
            ctx.translate(w / 2, h / 2);
            ctx.rotate(-Math.PI / 5);
            ctx.fillStyle = "rgba(37, 99, 235, 0.055)";
            ctx.font = "700 56px -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif";
            ctx.textAlign = "center";
            for (const y of [-h * 0.28, 0, h * 0.28]) {
              ctx.fillText(isEn ? "NexusRAG · EXPORT" : "NexusRAG · 导出文档", 0, y);
            }
            ctx.restore();
          },
          Math.round(pageW * 5),
          Math.round(pageH * 5)
        )
      : null;

    for (let p = 1; p <= pageCount; p++) {
      pdf.setPage(p);
      if (p > 1) {
        pdf.addImage(headerCanvas, "PNG", marginX, 7, contentWidthMm, (contentWidthMm * 54) / (contentWidthMm * 6));
      }
      if (watermarkData) {
        pdf.addImage(watermarkData, "PNG", 0, 0, pageW, pageH);
      }
      pdf.addImage(footerCanvas, "PNG", marginX, pageH - 12, contentWidthMm * 0.72, (contentWidthMm * 0.72 * 36) / (contentWidthMm * 5));
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      pdf.setTextColor(100, 116, 139);
      pdf.text(`${p} / ${pageCount}`, pageW - marginX, pageH - 9.5, { align: "right" });
    }

    opts.onProgress?.(96, "save");
    const blob = pdf.output("blob");
    const fileBase = (opts.fileBase || `${opts.title}-${localDateStamp()}`).replace(/[\\/:*?"<>|\r\n]+/g, "-");
    const filename = `${fileBase}.pdf`;
    const truncated = reachedMaxPages || pageCount >= MAX_PAGES;
    cleanup();
    downloadBlob(blob, filename);
    opts.onProgress?.(100, "done");
    return { filename, pageCount, blob, truncated };
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * 打印 HTML 备选：将 MarkdownView 渲染后的 HTML 生成 Blob URL，通过 <a target="_blank"> 打开新标签页
 * （不依赖 window.open 弹窗权限），同时返回结果便于提示用户 Ctrl+P 另存为 PDF；若 target 模式不可用可下载 HTML。
 */
export function openRenderedPrintFallback(opts: ExportPdfOptions, forceDownload = false): "opened" | "downloaded" {
  const isEn = opts.lang === "en";
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-12000px";
  host.style.top = "0";
  host.style.width = "840px";
  document.body.appendChild(host);
  const mountNode = document.createElement("div");
  host.appendChild(mountNode);
  const root = createRoot(mountNode);
  const exportedAtLabel = new Date().toLocaleString(isEn ? "en-US" : "zh-CN", { hour12: false });
  root.render(React.createElement(ExportDocument, { opts, exportedAtLabel }));
  const htmlContent = mountNode.innerHTML;
  try {
    root.unmount();
  } catch {
    // ignore
  }
  host.remove();

  const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<!doctype html><html lang="${isEn ? "en" : "zh-CN"}"><head><meta charset="utf-8"/>
<title>${escapeHtml(opts.title)} - NexusRAG</title>
<style>
body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#111827;margin:0 auto;max-width:800px;padding:24px;line-height:1.65;font-size:13px;background:#fff}
h1,h2,h3,h4{color:#0f172a;margin:10px 0 6px} p{margin:6px 0} pre{background:#f1f5f9;padding:10px;border-radius:6px;overflow-x:auto;white-space:pre-wrap}
code{font-family:ui-monospace,monospace;font-size:12px} table{width:100%;border-collapse:collapse;margin:8px 0}
th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;vertical-align:top} th{background:#f1f5f9}
blockquote{border-left:3px solid #2563eb;padding-left:12px;margin:8px 0;color:#334155}
button{display:none}
[data-pdf-block]{break-inside:avoid-page;page-break-inside:avoid}
@media print{body{max-width:none;padding:0}}
</style></head><body>${htmlContent}</body></html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  if (forceDownload) {
    downloadBlob(blob, `${opts.fileBase || opts.title}-print.html`);
    return "downloaded";
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "opened";
}
