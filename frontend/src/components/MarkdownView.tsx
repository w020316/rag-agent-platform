"use client";

import React from "react";

/**
 * 轻量 Markdown 渲染器（A-1）：
 * - 不依赖第三方库、不使用 dangerouslySetInnerHTML，纯 React 节点天然防 XSS；
 * - 支持：标题、**加粗**、*斜体*、`行内代码`、围栏代码块、表格、引用块、有序/无序列表、分隔线、链接；
 * - 支持引用角标 [n] 渲染为可点击按钮（由 citations 参数驱动）；
 * - 容忍流式输出中的不完整 Markdown（未闭合代码块按代码块渲染）。
 */

interface InlineCtx {
  citations?: Map<number, { fileName?: string; content: string; chunkId: number }> | null;
  onCitationClick?: (num: number) => void;
}

function renderInline(text: string, keyPrefix: string, ctx: InlineCtx): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // 依次匹配：行内代码 / 加粗 / 斜体 / 链接 / 引用角标
  const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]*\]\(https?:\/\/[^)\s]+\))|(\[\d{1,2}\])/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(<React.Fragment key={`${keyPrefix}-t${idx++}`}>{text.slice(last, match.index)}</React.Fragment>);
    }
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-c${idx++}`}
          className="px-1 py-0.5 rounded bg-slate-500/15 text-[0.85em] font-mono break-all"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={`${keyPrefix}-b${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("[")) {
      if (token.endsWith(")")) {
        // 链接 [text](url)
        const sep = token.indexOf("](");
        const label = token.slice(1, sep);
        const url = token.slice(sep + 2, -1);
        nodes.push(
          <a
            key={`${keyPrefix}-a${idx++}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#2563EB] hover:underline break-all"
          >
            {label || url}
          </a>
        );
      } else if (ctx.citations) {
        // 引用角标 [n]
        const num = Number(token.slice(1, -1));
        const citation = ctx.citations.get(num);
        if (citation) {
          nodes.push(
            <button
              key={`${keyPrefix}-cit${idx++}`}
              type="button"
              onClick={() => ctx.onCitationClick?.(num)}
              className="inline-flex items-center justify-center align-super mx-0.5 px-1.5 py-0 rounded-full text-[10px] font-semibold leading-none bg-[#2563EB]/15 text-[#2563EB] hover:bg-[#2563EB] hover:text-white transition-colors"
              aria-label={`查看引用来源 ${num}`}
              title={citation.fileName ? `${citation.fileName}（点击查看原文）` : "点击查看引用原文"}
            >
              {num}
            </button>
          );
        } else {
          nodes.push(<React.Fragment key={`${keyPrefix}-t${idx++}`}>{token}</React.Fragment>);
        }
      } else {
        nodes.push(<React.Fragment key={`${keyPrefix}-t${idx++}`}>{token}</React.Fragment>);
      }
    } else {
      // 斜体 *text*
      nodes.push(<em key={`${keyPrefix}-i${idx++}`}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) {
    nodes.push(<React.Fragment key={`${keyPrefix}-t${idx++}`}>{text.slice(last)}</React.Fragment>);
  }
  return nodes;
}

function renderTable(rows: string[], keyPrefix: string, ctx: InlineCtx): React.ReactNode {
  // 过滤对齐行（| --- | --- |）
  const dataRows = rows.filter((r) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(r));
  if (dataRows.length === 0) return null;
  const cells = dataRows.map((r) =>
    r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim())
  );
  const [header, ...body] = cells;
  return (
    <div key={`${keyPrefix}-tbl`} className="my-2 overflow-x-auto rounded-xl border border-inherit">
      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="border-b border-inherit bg-slate-500/5">
            {header.map((h, i) => (
              <th key={i} className="px-3 py-2 font-semibold">
                {renderInline(h, `${keyPrefix}-th${i}`, ctx)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, ri) => (
            <tr key={ri} className="border-b border-inherit last:border-b-0">
              {header.map((_, ci) => (
                <td key={ci} className="px-3 py-1.5 align-top">
                  {renderInline(row[ci] ?? "", `${keyPrefix}-td${ri}-${ci}`, ctx)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MarkdownView({
  content,
  citations,
  onCitationClick,
}: {
  content: string;
  citations?: { fileName?: string; content: string; chunkId: number }[] | null;
  onCitationClick?: (num: number) => void;
}) {
  const citationMap = React.useMemo(() => {
    if (!citations || citations.length === 0) return null;
    return new Map(citations.map((c, i) => [i + 1, c]));
  }, [citations]);
  const ctx: InlineCtx = { citations: citationMap, onCitationClick };

  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块（容忍未闭合）
    if (line.trimStart().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // 跳过闭合 ```
      blocks.push(
        <pre
          key={`md-${key++}`}
          className="my-2 p-3 rounded-xl bg-slate-500/10 overflow-x-auto text-xs font-mono leading-relaxed"
        >
          {lang && <div className="text-[10px] opacity-60 mb-1">{lang}</div>}
          <code className="whitespace-pre">{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // 标题
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const sizes: Record<number, string> = {
        1: "text-base font-bold mt-3 mb-1.5",
        2: "text-sm font-bold mt-3 mb-1.5",
        3: "text-sm font-semibold mt-2 mb-1",
        4: "text-xs font-semibold mt-2 mb-1",
        5: "text-xs font-semibold mt-1.5 mb-1",
        6: "text-xs font-semibold mt-1.5 mb-1",
      };
      blocks.push(
        <div key={`md-${key++}`} className={sizes[Math.min(level, 6)]}>
          {renderInline(headingMatch[2], `h${key}`, ctx)}
        </div>
      );
      i++;
      continue;
    }

    // 分隔线
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={`md-${key++}`} className="my-3 border-inherit" />);
      i++;
      continue;
    }

    // 表格（| 开头且下一行是对齐行或也是 | 行）
    if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
      const tableRows: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableRows.push(lines[i]);
        i++;
      }
      const table = renderTable(tableRows, `tbl${key}`, ctx);
      if (table) {
        blocks.push(table);
      }
      key++;
      continue;
    }

    // 引用块
    if (line.trimStart().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quoteLines.push(lines[i].trimStart().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={`md-${key++}`}
          className="my-2 pl-3 border-l-2 border-[#2563EB]/50 opacity-85 space-y-1"
        >
          {quoteLines.map((q, qi) => (
            <p key={qi}>{renderInline(q, `q${key}-${qi}`, ctx)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // 列表（无序 / 有序，容忍缩进）
    const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (listMatch) {
      const isOrdered = /\d/.test(listMatch[2]);
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (!m || (/\d/.test(m[2]) !== isOrdered)) break;
        items.push(m[3]);
        i++;
      }
      const ListTag = isOrdered ? "ol" : "ul";
      blocks.push(
        <ListTag
          key={`md-${key++}`}
          className={`my-1.5 pl-5 space-y-1 ${isOrdered ? "list-decimal" : "list-disc"}`}
        >
          {items.map((item, ii) => (
            <li key={ii}>{renderInline(item, `li${key}-${ii}`, ctx)}</li>
          ))}
        </ListTag>
      );
      continue;
    }

    // 空行
    if (line.trim() === "") {
      i++;
      continue;
    }

    // 普通段落（连续非空行合并）
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trimStart().startsWith("```") &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !lines[i].trim().startsWith("|") &&
      !lines[i].trimStart().startsWith(">") &&
      !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i]) &&
      !/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={`md-${key++}`} className="my-1.5">
        {paraLines.map((pl, pi) => (
          <React.Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, `p${key}-${pi}`, ctx)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="markdown-view leading-relaxed">{blocks}</div>;
}
