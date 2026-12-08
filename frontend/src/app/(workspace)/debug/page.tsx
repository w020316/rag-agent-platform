"use client";

import React, { useEffect, useState } from "react";
import { Activity, Menu, RefreshCw, Search } from "lucide-react";
import { api, RagTrace, SearchDebugChunk } from "../../../lib/api";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

function ScoreBar({
  label,
  value,
  highlight = false,
  subtleText,
}: {
  label: string;
  value?: number;
  highlight?: boolean;
  subtleText: string;
}) {
  if (value === undefined) return null;
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <div className="flex items-center gap-2 min-w-[140px]">
      <span className={`text-[11px] w-14 shrink-0 ${subtleText}`}>{label}</span>
      <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ease-out ${
            highlight ? "bg-[#2563EB]" : "bg-slate-400 dark:bg-slate-500"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span
        className={`text-[11px] tabular-nums w-12 text-right ${
          highlight ? "text-[#2563EB] font-semibold" : subtleText
        }`}
      >
        {value.toFixed(4)}
      </span>
    </div>
  );
}

/** L-2：Traces 时间列本地化格式化，展示原始 ISO/UTC 字符串难以阅读 */
function formatTraceTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export default function DebugPage() {
  const {
    darkMode,
    knowledgeBases,
    selectedKbId,
    setSelectedKbId,
    setSidebarOpen,
  } = useWorkspaceStore();

  const [query, setQuery] = useState("");
  const [topK, setTopK] = useState(5);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [chunks, setChunks] = useState<SearchDebugChunk[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [relevanceMap, setRelevanceMap] = useState<Record<number, boolean | null>>({});

  const [traces, setTraces] = useState<RagTrace[]>([]);
  const [tracesLoading, setTracesLoading] = useState(false);
  const [tracesError, setTracesError] = useState<string | null>(null);

  async function loadTraces() {
    setTracesLoading(true);
    setTracesError(null);
    try {
      const list = await api.listTraces();
      setTraces(Array.isArray(list) ? list : []);
    } catch (err) {
      setTracesError(err instanceof Error ? err.message : "加载 Traces 失败");
      setTraces([]);
    } finally {
      setTracesLoading(false);
    }
  }

  useEffect(() => {
    loadTraces();
  }, []);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKbId || !query.trim()) return;
    setSearching(true);
    setSearchError(null);
    const start = performance.now();
    try {
      const res = await api.searchDebug(selectedKbId, query.trim(), topK);
      setChunks(res.chunks || []);
      setRelevanceMap({});
      setLatencyMs(res.latencyMs ?? Math.round(performance.now() - start));
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "检索调试失败");
      setChunks([]);
      setLatencyMs(null);
    } finally {
      setSearching(false);
    }
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 ${
        darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900"
      }`}
    >
      <header
        className={`h-14 px-4 md:px-6 border-b backdrop-blur-sm flex items-center justify-between shrink-0 ${headerBg}`}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl hover:bg-slate-500/10 transition-colors"
            aria-label="打开侧边栏"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-sm font-semibold">检索调试与 Traces</h1>
            <p className={`text-[11px] ${subtleText}`}>
              单点混合检索得分分析与近期 RAG 调用链路追踪
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl w-full mx-auto space-y-6">
        {/* Single-point KB search debug panel */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Search className="w-4 h-4 text-[#2563EB]" />
              <span>单点知识库检索调试</span>
            </h2>
            {latencyMs !== null && (
              <span className="text-xs px-2.5 py-1 rounded-lg bg-[#2563EB]/12 text-[#2563EB] font-medium tabular-nums">
                耗时 {latencyMs} ms · {chunks.length} 条结果
              </span>
            )}
          </div>

          <form onSubmit={handleSearch} className="grid grid-cols-1 md:grid-cols-12 gap-3 md:items-end">
            <div className="md:col-span-3">
              <label htmlFor="debug-kb" className={`block text-[11px] mb-1 ${subtleText}`}>
                知识库
              </label>
              <select
                id="debug-kb"
                value={selectedKbId ?? ""}
                onChange={(e) =>
                  setSelectedKbId(e.target.value ? Number(e.target.value) : null)
                }
                aria-label="选择知识库"
                className={`w-full px-3 py-2 text-sm rounded-xl border focus:outline-none focus:border-[#2563EB] ${
                  darkMode
                    ? "bg-[#0F172A] border-slate-700 text-slate-200"
                    : "bg-white border-slate-300 text-slate-800"
                }`}
              >
                <option value="">选择知识库</option>
                {knowledgeBases.map((kb) => (
                  <option key={kb.id} value={kb.id}>
                    {kb.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-6">
              <label htmlFor="debug-query" className={`block text-[11px] mb-1 ${subtleText}`}>
                检索 Query
              </label>
              <input
                id="debug-query"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入检索 Query..."
                className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="md:col-span-1">
              <label htmlFor="debug-topk" className={`block text-[11px] mb-1 ${subtleText}`}>
                TopK
              </label>
              <input
                type="number"
                id="debug-topk"
                min={1}
                max={20}
                value={topK}
                onChange={(e) =>
                  setTopK(Math.max(1, Math.min(20, Number(e.target.value) || 5)))
                }
                aria-label="TopK：返回最相关的分块数量"
                className="w-full px-2 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] text-center tabular-nums"
              />
            </div>

            <button
              type="submit"
              disabled={!selectedKbId || !query.trim() || searching}
              className="md:col-span-2 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-medium transition-colors h-[38px]"
            >
              {searching ? "检索中..." : "执行检索"}
            </button>
          </form>

          {searchError && (
            <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
              {searchError}
            </div>
          )}

          {chunks.length > 0 && (
            <div className="space-y-3 pt-2">
              {(() => {
                const annotated = chunks.filter((c) => relevanceMap[c.chunkId] !== undefined && relevanceMap[c.chunkId] !== null);
                const relevantCount = annotated.filter((c) => relevanceMap[c.chunkId] === true).length;
                const precision = annotated.length > 0 ? Math.round((relevantCount / annotated.length) * 100) : null;
                const firstRelIdx = chunks.findIndex((c) => relevanceMap[c.chunkId] === true);
                const mrr = firstRelIdx >= 0 ? (1 / (firstRelIdx + 1)).toFixed(2) : null;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/20 text-xs">
                    <span className="font-medium text-[#2563EB]">
                      RAG 检索评估：已标注 {annotated.length}/{chunks.length}
                    </span>
                    <div className="flex items-center gap-4 tabular-nums">
                      <span>Precision@K: {precision !== null ? `${precision}%` : "--"}</span>
                      <span>MRR: {mrr ?? "--"}</span>
                    </div>
                  </div>
                );
              })()}
              {chunks.map((c, idx) => (
                <div
                  key={`${c.chunkId}-${idx}`}
                  className={`p-4 rounded-xl border text-xs space-y-3 ${
                    darkMode
                      ? "bg-[#0F172A]/60 border-slate-800"
                      : "bg-[#F8FAFC] border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#2563EB] tabular-nums">
                      #{idx + 1} · Chunk #{c.chunkId} · 文档 #{c.docId}
                      {c.fileName ? ` (${c.fileName})` : ""}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRelevanceMap((prev) => ({ ...prev, [c.chunkId]: prev[c.chunkId] === true ? null : true }))}
                        className={`px-2 py-1 rounded-md border text-[11px] transition-colors ${
                          relevanceMap[c.chunkId] === true
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : "border-slate-300 dark:border-slate-700 hover:border-emerald-500"
                        }`}
                      >
                        相关
                      </button>
                      <button
                        type="button"
                        onClick={() => setRelevanceMap((prev) => ({ ...prev, [c.chunkId]: prev[c.chunkId] === false ? null : false }))}
                        className={`px-2 py-1 rounded-md border text-[11px] transition-colors ${
                          relevanceMap[c.chunkId] === false
                            ? "bg-rose-600 text-white border-rose-600"
                            : "border-slate-300 dark:border-slate-700 hover:border-rose-500"
                        }`}
                      >
                        不相关
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <ScoreBar label="向量相似度" value={c.vectorScore} subtleText={subtleText} />
                    <ScoreBar label="全文匹配" value={c.fulltextScore} subtleText={subtleText} />
                    <ScoreBar label="重排融合分" value={c.rerankScore} subtleText={subtleText} />
                    <ScoreBar label="最终分" value={c.score} highlight subtleText={subtleText} />
                  </div>

                  <p className="leading-relaxed whitespace-pre-wrap">{c.content}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent RAG Traces viewer */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2563EB]" />
              <span>近期 RAG Traces</span>
            </h2>
            <button
              type="button"
              onClick={loadTraces}
              disabled={tracesLoading}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${tracesLoading ? "animate-spin" : ""}`} />
              <span>刷新</span>
            </button>
          </div>

          {tracesError && (
            <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
              {tracesError}
            </div>
          )}

          {traces.length === 0 && !tracesLoading ? (
            <p className={`text-xs py-4 text-center ${subtleText}`}>暂无 RAG Trace 记录</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={`border-b border-inherit ${subtleText}`}>
                    <th className="py-2.5 pr-4 font-medium">Query</th>
                    <th className="py-2.5 pr-4 font-medium">耗时</th>
                    <th className="py-2.5 pr-4 font-medium">Token 用量</th>
                    <th className="py-2.5 pr-4 font-medium">命中 Chunk IDs</th>
                    <th className="py-2.5 font-medium">时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-inherit">
                  {traces.map((t) => {
                    const tokens =
                      t.tokenUsage ??
                      ((t.promptTokens ?? 0) + (t.completionTokens ?? 0) || "-");
                    return (
                      <tr key={t.id} className="hover:bg-slate-500/5 transition-colors">
                        <td className="py-2.5 pr-4 max-w-xs truncate font-medium">
                          {t.query}
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums">
                          {t.latencyMs} ms
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums">
                          {tokens}
                        </td>
                        <td className={`py-2.5 pr-4 tabular-nums ${subtleText}`}>
                          {t.chunkIds && t.chunkIds.length > 0
                            ? t.chunkIds.join(", ")
                            : "-"}
                        </td>
                        <td className={`py-2.5 whitespace-nowrap tabular-nums ${subtleText}`}>
                          {formatTraceTime(t.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
