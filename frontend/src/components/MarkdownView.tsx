"use client";

import React from "react";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

/* ---------------- 轻量语法高亮（P2-8）：纯 React 节点，无 dangerouslySetInnerHTML ---------------- */

const KEYWORDS: Record<string, string[]> = {
  js: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "class", "new", "await", "async", "import", "export", "from", "default", "try", "catch", "finally", "throw", "typeof", "instanceof", "this", "of", "in", "null", "undefined", "true", "false"],
  python: ["def", "class", "import", "from", "return", "if", "elif", "else", "for", "while", "try", "except", "finally", "with", "as", "lambda", "None", "True", "False", "and", "or", "not", "in", "is", "pass", "raise", "yield", "async", "await"],
  java: ["public", "private", "protected", "class", "interface", "extends", "implements", "static", "final", "void", "return", "new", "if", "else", "for", "while", "try", "catch", "finally", "throw", "throws", "import", "package", "null", "true", "false", "this", "super"],
  sql: ["SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "JOIN", "LEFT", "RIGHT", "INNER", "ON", "GROUP", "BY", "ORDER", "LIMIT", "OFFSET", "AND", "OR", "NOT", "NULL", "AS", "COUNT", "CREATE", "TABLE", "INDEX", "ALTER", "DROP"],
  bash: ["if", "then", "else", "fi", "for", "do", "done", "while", "case", "esac", "function", "echo", "export", "cd", "return", "local"],
  go: ["package", "import", "func", "return", "if", "else", "for", "range", "var", "const", "type", "struct", "interface", "map", "go", "defer", "chan", "nil", "true", "false"],
};

function normalizeLang(lang: string): string {
  const l = (lang || "").toLowerCase();
  if (["javascript", "jsx", "js"].includes(l)) return "js";
  if (["typescript", "tsx", "ts"].includes(l)) return "js";
  if (["py", "python"].includes(l)) return "python";
  if (["java", "kotlin"].includes(l)) return "java";
  if (["sql", "postgresql", "psql"].includes(l)) return "sql";
  if (["sh", "shell", "zsh", "bash", "powershell", "ps1"].includes(l)) return "bash";
  if (["go", "golang"].includes(l)) return "go";
  if (["json"].includes(l)) return "json";
  return "";
}

// P2-15 / axe：代码高亮在浅色与深色主题下都需达到 WCAG AA（≥ 4.5:1）对比度，
// 原 600 档在浅色底（尤其半透明 slate 背景上）仅 2.83–3.59:1，统一提升到 700 档（深色仍用 300/400 档）
const TOKEN_CLASS = {
  comment: "text-slate-600 dark:text-slate-400 italic",
  string: "text-emerald-700 dark:text-emerald-300",
  number: "text-amber-700 dark:text-amber-300",
  keyword: "text-sky-700 dark:text-sky-300",
  property: "text-sky-700 dark:text-sky-300",
};

/** 将代码切分为高亮片段；无法识别的语言按纯文本渲染 */
function highlightCode(code: string, lang: string): React.ReactNode {
  const normalized = normalizeLang(lang);
  if (!normalized) return code;

  if (normalized === "json") {
    const jsonPattern = /("(?:[^"\\]|\\.)*")(\s*:)?|(\b-?\d+(?:\.\d+)?\b)|(\b(?:true|false|null)\b)/g;
    const nodes: React.ReactNode[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    let idx = 0;
    while ((match = jsonPattern.exec(code)) !== null) {
      if (match.index > last) nodes.push(code.slice(last, match.index));
      if (match[1] !== undefined) {
        nodes.push(
          <span key={`j${idx++}`} className={match[2] ? TOKEN_CLASS.property : TOKEN_CLASS.string}>
            {match[1]}
          </span>
        );
        if (match[2]) nodes.push(match[2]);
      } else if (match[3] !== undefined) {
        nodes.push(<span key={`j${idx++}`} className={TOKEN_CLASS.number}>{match[3]}</span>);
      } else if (match[4] !== undefined) {
        nodes.push(<span key={`j${idx++}`} className={TOKEN_CLASS.keyword}>{match[4]}</span>);
      }
      last = match.index + match[0].length;
    }
    if (last < code.length) nodes.push(code.slice(last));
    return nodes;
  }

  const keywords = KEYWORDS[normalized] ?? [];
  const keywordSet = new Set(keywords.map((k) => k.toLowerCase()));
  const commentPrefix = normalized === "python" || normalized === "bash" ? "#" : "//";
  // 组合匹配：注释 / 字符串 / 数字 / 标识符
  const tokenPattern = new RegExp(
    `(${commentPrefix}[^\\n]*)|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][A-Za-z0-9_$]*)`,
    "g"
  );
  const nodes: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = tokenPattern.exec(code)) !== null) {
    if (match.index > last) nodes.push(code.slice(last, match.index));
    const [raw, comment, str, num, word] = match;
    if (comment) {
      nodes.push(<span key={`c${idx++}`} className={TOKEN_CLASS.comment}>{raw}</span>);
    } else if (str) {
      nodes.push(<span key={`s${idx++}`} className={TOKEN_CLASS.string}>{raw}</span>);
    } else if (num) {
      nodes.push(<span key={`n${idx++}`} className={TOKEN_CLASS.number}>{raw}</span>);
    } else if (word && keywordSet.has(word.toLowerCase())) {
      nodes.push(<span key={`k${idx++}`} className={TOKEN_CLASS.keyword}>{raw}</span>);
    } else {
      nodes.push(raw);
    }
    last = match.index + raw.length;
  }
  if (last < code.length) nodes.push(code.slice(last));
  return nodes;
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const language = useWorkspaceStore((s) => s.language);
  const isEn = language === "en";
  const [copyState, setCopyState] = React.useState<"idle" | "copied" | "failed">("idle");
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  function fallbackCopy(text: string) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  async function handleCopy() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        ok = true;
      }
    } catch {
      ok = fallbackCopy(code);
    }
    if (!ok) ok = fallbackCopy(code);
    setCopyState(ok ? "copied" : "failed");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopyState("idle"), 2000);
  }

  return (
    <div className="my-2 rounded-xl border border-inherit bg-slate-500/10 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-inherit">
        <span className="text-[10px] font-mono opacity-60">{lang || "text"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className={`text-[10px] px-2 py-0.5 rounded-md hover:bg-slate-500/20 transition-colors ${
            copyState === "failed" ? "text-red-500" : copyState === "copied" ? "text-emerald-500" : ""
          }`}
          aria-label={copyState === "copied" ? (isEn ? "Code copied" : "已复制代码块") : copyState === "failed" ? (isEn ? "Copy failed" : "复制失败") : (isEn ? "Copy code block" : "复制代码块")}
          aria-live="polite"
          title={copyState === "failed" ? (isEn ? "Copy failed, select and copy manually" : "复制失败，请手动选中代码复制") : (isEn ? "Copy code block" : "复制代码块内容")}
        >
          {copyState === "copied" ? (isEn ? "Copied ✓" : "已复制 ✓") : copyState === "failed" ? (isEn ? "Failed" : "复制失败") : (isEn ? "Copy" : "复制")}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed">
        <code className="whitespace-pre">{highlightCode(code, lang)}</code>
      </pre>
    </div>
  );
}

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
              className="inline-flex align-super mx-0.5 px-1 py-0 rounded text-[9px] font-semibold leading-[1.35] border border-[#2563EB]/40 bg-[#2563EB]/10 text-[#2563EB] hover:bg-[#2563EB] hover:text-white transition-colors"
              aria-label={`查看引用来源 ${num}`}
              title={citation.fileName ? `${citation.fileName}（点击查看原文）` : "点击查看引用原文"}
            >
              [{num}]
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
    <div key={`${keyPrefix}-tbl`} className="my-2">
      <p className="sm:hidden text-[10px] opacity-60 mb-1">表格较宽，可左右滑动查看完整列</p>
      <div className="overflow-x-auto rounded-xl border border-inherit">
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

  // 引用角标单独成行（如列表项后一行只有「[1]」）时并入上一行，避免角标被渲染成孤立段落
  const normalizedContent = content.replace(
    /\n(?=[ \t]*\[\d{1,2}\](?:[ \t]*\[\d{1,2}\])*[ \t]*(?:\n|$))/g,
    " "
  );
  const lines = normalizedContent.split("\n");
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
      blocks.push(<CodeBlock key={`md-${key++}`} code={codeLines.join("\n")} lang={lang} />);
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
