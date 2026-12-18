"use client";

import React, { useEffect, useState } from "react";
import { Activity, Download, Menu, Pencil, Play, RefreshCw, Save, Search, Trash2, X } from "lucide-react";
import { api, AiProviderStatus, EvalAnnotation, EvalBatch, EvalBatchCompareItem, RagEval, RagTrace, SearchDebugChunk, SearchDebugResponse } from "../../../lib/api";
import { formatDateTime, formatExportTime, localDateStamp, localTimezoneLabel, toLocalIso } from "../../../lib/time";
import { csvLine } from "../../../lib/csv";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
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

/** L-2：Traces 时间列本地化格式化（后端为无时区 UTC，统一转本地时区） */
function formatTraceTime(iso: string): string {
  return formatDateTime(iso);
}

function traceTokenTotal(t: { tokenUsage?: number; promptTokens?: number; completionTokens?: number }): number | null {
  if (t.tokenUsage != null && t.tokenUsage > 0) return t.tokenUsage;
  const sum = (t.promptTokens ?? 0) + (t.completionTokens ?? 0);
  return sum > 0 ? sum : null;
}

function formatDelta(value: number, digits: number, suffix = ""): string {
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return `${normalized > 0 ? "+" : ""}${normalized.toFixed(digits)}${suffix}`;
}

function formatScoreCell(value: unknown): string {
  if (value == null) return "-";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(4);
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "是" : "否";
  return String(value);
}

export default function DebugPage() {
  const {
    darkMode,
    knowledgeBases,
    selectedKbId,
    setSelectedKbId,
    setSidebarOpen,
    showToast,
  } = useWorkspaceStore();

  const [query, setQuery] = useState("");
  const [topK, setTopK] = useState(5);
  /** 模型通道状态（v2.8.0）：主通道 + AI_FALLBACKS 备用通道；请求失败静默降级，不阻塞页面 */
  const [aiProviders, setAiProviders] = useState<AiProviderStatus[]>([]);
  const [aiProvidersLoading, setAiProvidersLoading] = useState(false);
  const [aiProvidersError, setAiProvidersError] = useState<string | null>(null);
  /** 检索参数（P1-3）：与聊天页同口径的阈值与混合权重，可现场调整 */
  const [minScore, setMinScore] = useState(0.5);
  const [vectorWeight, setVectorWeight] = useState(0.5);
  const [appliedConfig, setAppliedConfig] = useState<SearchDebugResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [chunks, setChunks] = useState<SearchDebugChunk[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [relevanceMap, setRelevanceMap] = useState<Record<number, boolean | null>>({});
  const [savingEval, setSavingEval] = useState(false);

  const [traces, setTraces] = useState<RagTrace[]>([]);
  /** 正在沉淀为评估用例的 Trace ID */
  const [savingTraceId, setSavingTraceId] = useState<number | string | null>(null);
  const [tracesLoading, setTracesLoading] = useState(false);
  const [tracesError, setTracesError] = useState<string | null>(null);

  // M-10：评估记录历史
  const [evals, setEvals] = useState<RagEval[]>([]);
  const [evalsLoading, setEvalsLoading] = useState(false);

  // 批量回归评测
  const [batches, setBatches] = useState<EvalBatch[]>([]);
  const [batchName, setBatchName] = useState("");
  const [batchTopK, setBatchTopK] = useState(5);
  const [batchInput, setBatchInput] = useState("");
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [evalEdit, setEvalEdit] = useState<RagEval | null>(null);
  const [evalEditQuery, setEvalEditQuery] = useState("");
  const [evalEditTopK, setEvalEditTopK] = useState(5);
  const [evalEditAnns, setEvalEditAnns] = useState<EvalAnnotation[]>([]);
  const [evalEditBusy, setEvalEditBusy] = useState(false);
  const [evalDeleteTarget, setEvalDeleteTarget] = useState<RagEval | null>(null);
  const [evalDeleteBusy, setEvalDeleteBusy] = useState(false);
  const [batchDeleteTarget, setBatchDeleteTarget] = useState<EvalBatch | null>(null);
  const [batchDeleteBusy, setBatchDeleteBusy] = useState(false);
  const [leftBatch, setLeftBatch] = useState<number | null>(null);
  const [rightBatch, setRightBatch] = useState<number | null>(null);
  const [compareResult, setCompareResult] = useState<{
    left: EvalBatch;
    right: EvalBatch;
    precisionDelta: number;
    mrrDelta: number;
    baselineId?: number;
    compareId?: number;
    items?: EvalBatchCompareItem[];
  } | null>(null);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [batchDetail, setBatchDetail] = useState<EvalBatch | null>(null);
  const [batchDetailLoading, setBatchDetailLoading] = useState(false);
  const [traceDetail, setTraceDetail] = useState<RagTrace | null>(null);
  const [traceDetailLoading, setTraceDetailLoading] = useState(false);
  const [traceDetailError, setTraceDetailError] = useState<string | null>(null);

  // 弹窗统一支持 Esc 关闭（Trace 详情 / 批次明细 / 评估编辑），编辑保存中不关闭
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (evalEdit) {
        if (!evalEditBusy) setEvalEdit(null);
        return;
      }
      if (traceDetail) {
        setTraceDetail(null);
        return;
      }
      if (batchDetail) {
        setBatchDetail(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [evalEdit, evalEditBusy, traceDetail, batchDetail]);

  async function loadEvals() {
    setEvalsLoading(true);
    try {
      const list = await api.listEvaluations();
      setEvals(Array.isArray(list) ? list : []);
    } catch {
      setEvals([]);
    } finally {
      setEvalsLoading(false);
    }
  }

  useEffect(() => {
    loadEvals();
    loadBatches();
  }, []);

  async function loadBatches() {
    try {
      const list = await api.listEvalBatches();
      setBatches(Array.isArray(list) ? list : []);
    } catch {
      setBatches([]);
    }
  }

  async function handleRunBatch() {
    if (!selectedKbId) {
      setBatchError("请先选择知识库");
      return;
    }
    const items = batchInput
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [query, expected] = line.split("|");
        const ids = (expected || "")
          .split(/[,，\s]+/)
          .map((v) => Number(v.trim()))
          .filter((v) => Number.isFinite(v) && v > 0);
        return { query: (query || "").trim(), expectedChunkIds: ids };
      })
      .filter((item) => item.query.length > 0);
    if (items.length === 0) {
      setBatchError("请每行输入一条问题，格式：问题|期望分块ID（逗号分隔，可留空）");
      return;
    }
    if (items.length > 50) {
      setBatchError("单批次最多 50 条问题");
      return;
    }
    const normalizedTopK = Math.max(1, Math.min(20, Number(batchTopK) || 5));
    const runKbId = selectedKbId;
    const runKbName = knowledgeBases.find((kb) => kb.id === runKbId)?.name;
    setBatchError(null);
    setBatchNotice(null);
    setBatchRunning(true);
    try {
      const res = await api.runEvalBatch({
        name: batchName.trim() || `回归批次 ${new Date().toLocaleString("zh-CN")}`,
        kbId: runKbId,
        topK: normalizedTopK,
        items,
      });
      setBatchName("");
      // 回归完成后保持原有知识库选择（避免列表刷新/竞态导致选择器回到占位符）
      const current = useWorkspaceStore.getState();
      if (current.selectedKbId !== runKbId) {
        setSelectedKbId(runKbId);
      }
      await loadBatches();
      if (res?.staleExpectedCount && res.staleExpectedCount > 0) {
        const ids = (res.staleExpectedChunkIds ?? []).slice(0, 10).join(", ");
        setBatchNotice(
          `注意：本批次有 ${res.staleExpectedCount} 个期望分块 ID 已不存在（可能因文档重建/删除失效）：${ids}${res.staleExpectedCount > 10 ? " 等" : ""}。这些 ID 不会命中，建议更新评测集后重跑。`
        );
      }
      showToast(`批量回归完成：${items.length} 条问题（知识库：${runKbName ?? `#${runKbId}`}）`, "success");
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : "批量回归失败");
    } finally {
      setBatchRunning(false);
    }
  }

  async function handleCompare() {
    if (!leftBatch || !rightBatch) {
      showToast("请选择两个批次进行对比", "error");
      return;
    }
    try {
      const res = await api.compareEvalBatches(leftBatch, rightBatch);
      setCompareResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "批次对比失败");
    }
  }

  async function openBatchDetail(id: number) {
    setBatchDetailLoading(true);
    try {
      const detail = await api.getEvalBatch(id);
      setBatchDetail(detail);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "加载批次明细失败");
    } finally {
      setBatchDetailLoading(false);
    }
  }

  async function openTraceDetail(id: number | string) {
    setTraceDetail({ id, query: "", latencyMs: 0, createdAt: "" } as RagTrace);
    setTraceDetailError(null);
    setTraceDetailLoading(true);
    try {
      const detail = await api.getTraceDetail(id);
      setTraceDetail(detail);
    } catch (err) {
      setTraceDetailError(err instanceof Error ? err.message : "加载 Trace 详情失败");
    } finally {
      setTraceDetailLoading(false);
    }
  }

  async function handleDeleteBatch(id: number) {
    if (batchDeleteBusy) return;
    setBatchDeleteBusy(true);
    try {
      await api.deleteEvalBatch(id);
      setBatches((prev) => prev.filter((b) => b.id !== id));
      if (leftBatch === id) setLeftBatch(null);
      if (rightBatch === id) setRightBatch(null);
      setBatchDeleteTarget(null);
      showToast("评测批次已删除", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除批次失败");
    } finally {
      setBatchDeleteBusy(false);
    }
  }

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

  /** 一键沉淀（缺失功能 #7）：将 Trace 记录转为评估用例，命中分块全部预标注为相关，可后续复核调整 */
  async function handleSaveEvalFromTrace(t: RagTrace) {
    if (!t.chunkIds || t.chunkIds.length === 0) {
      showToast("该 Trace 没有命中的分块，无法沉淀为评估用例", "error");
      return;
    }
    setSavingTraceId(t.id);
    try {
      await api.saveEvaluation({
        kbId: t.kbId ?? selectedKbId,
        query: t.query,
        topK: t.chunkIds.length,
        annotations: t.chunkIds.map((id) => ({ chunkId: id, relevant: true })),
        precisionK: 1,
        mrr: 1,
      });
      showToast("已沉淀为评估用例（命中分块默认标注为相关），可在评估历史中复核调整", "success");
      await loadEvals();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "沉淀评估用例失败");
    } finally {
      setSavingTraceId(null);
    }
  }

  /** M-10：保存当前评估结果 */
  async function handleSaveEval() {
    const annotated = chunks.filter((c) => relevanceMap[c.chunkId] !== undefined && relevanceMap[c.chunkId] !== null);
    if (annotated.length === 0 || !query.trim()) {
      showToast("请先执行检索并标注至少一条相关性结果", "error");
      return;
    }
    const relevantCount = annotated.filter((c) => relevanceMap[c.chunkId] === true).length;
    const precision = relevantCount / annotated.length;
    const firstRelIdx = chunks.findIndex((c) => relevanceMap[c.chunkId] === true);
    const mrr = firstRelIdx >= 0 ? 1 / (firstRelIdx + 1) : null;
    const annotations: EvalAnnotation[] = annotated.map((c) => ({
      chunkId: c.chunkId,
      relevant: relevanceMap[c.chunkId] === true,
    }));
    setSavingEval(true);
    try {
      await api.saveEvaluation({
        kbId: selectedKbId,
        query: query.trim(),
        topK,
        annotations,
        precisionK: precision,
        mrr,
      });
      showToast("评估结果已保存，可在下方历史记录中查看与导出", "success");
      await loadEvals();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存评估失败");
    } finally {
      setSavingEval(false);
    }
  }

  /** M-10：导出评估历史（JSON / CSV），时间统一为本地时区并标注时区 */
  function handleExportEvals(format: "json" | "csv") {
    if (evals.length === 0) {
      showToast("暂无评估记录可导出", "error");
      return;
    }
    const tzLabel = localTimezoneLabel();
    const stamp = localDateStamp();
    let content: string;
    let mime: string;
    if (format === "json") {
      const payload = {
        exportedAt: toLocalIso(new Date()),
        exportedTimezone: tzLabel,
        total: evals.length,
        evaluations: evals.map((e) => ({
          ...e,
          createdAt: e.createdAt ? toLocalIso(e.createdAt) : e.createdAt,
          createdAtLocal: e.createdAt ? formatExportTime(e.createdAt) : null,
        })),
      };
      content = JSON.stringify(payload, null, 2);
      mime = "application/json;charset=utf-8";
    } else {
      const header = `id,query,topK,precision,mrr,annotated,relevant,createdAt(本地时间 ${tzLabel})`;
      const rows = evals.map((e) => {
        const annotated = e.annotations?.length ?? 0;
        const relevant = e.annotations?.filter((a) => a.relevant).length ?? 0;
        return csvLine([
          e.id,
          e.query,
          e.topK,
          e.precisionK != null ? e.precisionK.toFixed(4) : "",
          e.mrr != null ? e.mrr.toFixed(4) : "",
          annotated,
          relevant,
          e.createdAt ? formatExportTime(e.createdAt) : "",
        ]);
      });
      content = "\uFEFF" + [header, ...rows].join("\n");
      mime = "text/csv;charset=utf-8";
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const filename = `nexusrag-evaluations-${stamp}.${format}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    showToast(`已导出 ${evals.length} 条评估记录（${format.toUpperCase()}，时间按本地时区 ${tzLabel}），文件：${filename}（浏览器默认下载目录）`, "success");
  }

  function openEvalEdit(e: RagEval) {
    setEvalEdit(e);
    setEvalEditQuery(e.query);
    setEvalEditTopK(e.topK);
    setEvalEditAnns((e.annotations ?? []).map((a) => ({ chunkId: a.chunkId, relevant: !!a.relevant })));
  }

  async function handleSaveEvalEdit() {
    if (!evalEdit || evalEditBusy) return;
    const trimmed = evalEditQuery.trim();
    if (!trimmed) {
      showToast("请输入问题内容", "error");
      return;
    }
    const normalizedTopK = Math.max(1, Math.min(20, Number(evalEditTopK) || 5));
    if (evalEditAnns.length === 0) {
      showToast("至少保留一条分块标注", "error");
      return;
    }
    const relevantCount = evalEditAnns.filter((a) => a.relevant).length;
    const precision = relevantCount / evalEditAnns.length;
    const firstRelIdx = evalEditAnns.findIndex((a) => a.relevant);
    const mrr = firstRelIdx >= 0 ? 1 / (firstRelIdx + 1) : null;
    setEvalEditBusy(true);
    try {
      const updated = await api.updateEvaluation(evalEdit.id, {
        query: trimmed,
        topK: normalizedTopK,
        annotations: evalEditAnns,
        precisionK: precision,
        mrr,
      });
      setEvals((prev) =>
        prev.map((item) =>
          item.id === evalEdit.id
            ? {
                ...item,
                query: updated?.query ?? trimmed,
                topK: updated?.topK ?? normalizedTopK,
                annotations: updated?.annotations ?? evalEditAnns,
                precisionK: updated?.precisionK ?? precision,
                mrr: updated?.mrr !== undefined ? updated.mrr : mrr,
              }
            : item
        )
      );
      showToast("评估用例已更新", "success");
      setEvalEdit(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新评估用例失败");
    } finally {
      setEvalEditBusy(false);
    }
  }

  async function handleDeleteEval(id: number) {
    if (evalDeleteBusy) return;
    setEvalDeleteBusy(true);
    try {
      await api.deleteEvaluation(id);
      setEvals((prev) => prev.filter((e) => e.id !== id));
      setEvalDeleteTarget(null);
      showToast("评估记录已删除", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除评估记录失败");
    } finally {
      setEvalDeleteBusy(false);
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKbId || !query.trim()) return;
    setSearching(true);
    setSearchError(null);
    const start = performance.now();
    try {
      const res = await api.searchDebug(selectedKbId, query.trim(), topK, { minScore, vectorWeight });
      setChunks(res.chunks || []);
      setAppliedConfig(res);
      setRelevanceMap({});
      setLatencyMs(res.latencyMs ?? Math.round(performance.now() - start));
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "检索调试失败");
      setChunks([]);
      setAppliedConfig(null);
      setLatencyMs(null);
    } finally {
      setSearching(false);
    }
  }

  async function loadAiProviders() {
    setAiProvidersLoading(true);
    setAiProvidersError(null);
    try {
      const list = await api.listAiProviders();
      setAiProviders(Array.isArray(list) ? list : []);
    } catch (err) {
      // 静默降级：通道状态只是辅助信息，失败不影响检索调试主流程
      setAiProviders([]);
      setAiProvidersError(err instanceof Error ? err.message : "加载模型通道状态失败");
    } finally {
      setAiProvidersLoading(false);
    }
  }

  useEffect(() => {
    void loadAiProviders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        {/* 模型通道状态（v2.8.0）：展示主通道与 AI_FALLBACKS 备用通道的健康状态与冷却剩余 */}
        <section className={`p-4 rounded-2xl border space-y-2 ${cardBg}`} aria-label="模型通道状态">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2563EB]" />
              <span>模型通道状态</span>
            </h2>
            <button
              type="button"
              onClick={() => void loadAiProviders()}
              disabled={aiProvidersLoading}
              className={`px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] inline-flex items-center gap-1 disabled:opacity-50 ${subtleText}`}
            >
              <RefreshCw className={`w-3 h-3 ${aiProvidersLoading ? "animate-spin" : ""}`} />
              刷新
            </button>
          </div>
          {aiProvidersError ? (
            <p className={`text-[11px] ${subtleText}`}>
              通道状态暂不可用（不影响检索与问答）：{aiProvidersError}
            </p>
          ) : aiProviders.length === 0 ? (
            <p className={`text-[11px] ${subtleText}`}>
              {aiProvidersLoading ? "正在加载模型通道状态..." : "暂无模型通道信息"}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {aiProviders.map((provider) => {
                const statusLabel =
                  provider.status === "UP"
                    ? "正常"
                    : provider.status === "COOLING"
                    ? "冷却中"
                    : "不可用";
                const statusCls =
                  provider.status === "UP"
                    ? "bg-[#059669]/15 text-[#059669]"
                    : provider.status === "COOLING"
                    ? "bg-[#D97706]/15 text-[#D97706]"
                    : "bg-[#DC2626]/15 text-[#DC2626]";
                return (
                  <div
                    key={`${provider.name}-${provider.role}`}
                    className="px-3 py-2 rounded-xl border border-slate-300/60 dark:border-slate-700 text-[11px] space-y-1"
                    title={provider.lastError || undefined}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{provider.name}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${statusCls}`}>
                        {statusLabel}
                      </span>
                    </div>
                    <div className={`${subtleText} truncate`}>
                      {provider.role === "primary" ? "主通道" : "备用通道"} · {provider.model || "-"}
                    </div>
                    {provider.cooldownRemainingSec > 0 && (
                      <div className={`${subtleText} tabular-nums`}>
                        {`冷却剩余 ${provider.cooldownRemainingSec}s`}
                      </div>
                    )}
                    {provider.lastError && (
                      <div className="text-[#DC2626] truncate" title={provider.lastError}>
                        {provider.lastError}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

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

            <div className="md:col-span-5">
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

            <div className="md:col-span-2">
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
                className="w-full h-[38px] px-2 py-0 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] text-center tabular-nums"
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

          {/* 高级检索参数（P1-3）：开放阈值与混合权重，调试结果与聊天页同口径 */}
          <div className={`grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl border ${darkMode ? "border-slate-800 bg-[#0F172A]/40" : "border-slate-200 bg-[#F8FAFC]"}`}>
            <label className="text-[11px] space-y-1 block">
              <span className={subtleText}>相关性阈值（min-score）</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={minScore}
                onChange={(e) => setMinScore(Math.max(0, Math.min(1, Number(e.target.value) || 0)))}
                className="w-full px-2 py-1.5 text-xs rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] tabular-nums"
              />
            </label>
            <label className="text-[11px] space-y-1 block">
              <span className={subtleText}>
                向量权重 {vectorWeight.toFixed(2)} · 词法权重 {(1 - vectorWeight).toFixed(2)}
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={vectorWeight}
                onChange={(e) => setVectorWeight(Number(e.target.value))}
                className="w-full accent-[#2563EB]"
                aria-label="向量权重，词法权重为 1 减去该值"
              />
            </label>
            <p className={`text-[10px] leading-relaxed self-end ${subtleText}`}>
              阈值越高越严格；低于阈值的分块在聊天页不会进入引用，此处会标灰并标注「未命中」。
            </p>
          </div>

          {searchError && (
            <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
              {searchError}
            </div>
          )}

          {chunks.length > 0 && (
            <div className="space-y-3 pt-2">
              {appliedConfig && (
                <div className={`px-3 py-2 rounded-xl border text-[11px] flex flex-wrap items-center gap-x-4 gap-y-1 ${darkMode ? "border-slate-800 bg-[#0F172A]/60" : "border-slate-200 bg-[#F8FAFC]"}`}>
                  <span className={`font-medium ${subtleText}`}>生效参数</span>
                  <span className="tabular-nums">{`阈值 ${(appliedConfig.minScore ?? 0).toFixed(2)}`}</span>
                  <span className="tabular-nums">
                    {`权重 向量 ${(appliedConfig.vectorWeight ?? 0).toFixed(2)} / 词法 ${(appliedConfig.lexicalWeight ?? 0).toFixed(2)}`}
                  </span>
                  <span>
                    {`嵌入 ${appliedConfig.embeddingModel ?? "-"}${
                      appliedConfig.embeddingDimension != null && appliedConfig.embeddingDimension > 0
                        ? `（${appliedConfig.embeddingDimension} 维）`
                        : ""
                    }`}
                  </span>
                  <span>{`重排 ${appliedConfig.rerankMode === "external" ? "外部重排" : "词法兜底"}`}</span>
                  <span className="text-[#2563EB] font-semibold tabular-nums">
                    {`命中 ${appliedConfig.hitCount ?? 0}/${chunks.length}`}
                  </span>
                </div>
              )}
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
                      {/* M-10：评估结果沉淀 */}
                      <button
                        type="button"
                        onClick={handleSaveEval}
                        disabled={savingEval || annotated.length === 0}
                        className="px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                        title="将本次标注与指标保存到评估历史"
                      >
                        <Save className="w-3 h-3" />
                        {savingEval ? "保存中..." : "保存评估"}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {chunks.map((c, idx) => {
                const belowThreshold = c.belowThreshold === true;
                return (
                <div
                  key={`${c.chunkId}-${idx}`}
                  className={`p-4 rounded-xl border text-xs space-y-3 ${
                    belowThreshold
                      ? darkMode
                        ? "bg-[#0F172A]/30 border-slate-800 opacity-70"
                        : "bg-slate-50 border-slate-200 opacity-75"
                      : darkMode
                      ? "bg-[#0F172A]/60 border-slate-800"
                      : "bg-[#F8FAFC] border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`font-semibold tabular-nums ${belowThreshold ? "text-slate-400" : "text-[#2563EB]"}`}>
                      #{idx + 1} ·{" "}
                      {/* B-8：展示文档内分块序号，全局 ID 仅作次要信息 */}
                      {c.chunkIndex != null ? `第 ${c.chunkIndex + 1} 块` : `Chunk #${c.chunkId}`}
                      {` · 文档 #${c.docId}`}
                      {c.fileName ? ` (${c.fileName})` : ""}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {belowThreshold && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-500/15 text-slate-400">
                          低于阈值 · 未命中
                        </span>
                      )}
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
                );
              })}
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
            <p className={`text-xs py-4 text-center ${subtleText}`}>
              暂无 RAG Trace 记录。Traces 仅记录问答链路，检索调试不会写入；可去问答页提问后刷新查看。
            </p>
          ) : (
            <>
            <p className={`text-[11px] lg:hidden ${subtleText}`}>
              提示：表格可左右滑动查看「耗时 / Token / 命中分块 / 时间」等更多列
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead>
                  <tr className={`border-b border-inherit ${subtleText}`}>
                    <th className="py-2.5 pr-4 font-medium">Query</th>
                    <th className="py-2.5 pr-4 font-medium">耗时</th>
                    <th className="py-2.5 pr-4 font-medium" title="由模型供应商返回的 Token 统计；未上报时显示 -">Token 用量</th>
                    <th className="py-2.5 pr-4 font-medium">命中 Chunk IDs</th>
                    <th className="py-2.5 pr-4 font-medium">时间</th>
                    <th className="py-2.5 font-medium">沉淀</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-inherit">
                  {traces.map((t, traceIdx) => {
                    const tokens = traceTokenTotal(t);
                    return (
                      <tr key={`${t.id}-${traceIdx}`} className="hover:bg-slate-500/5 transition-colors">
                        <td className="py-2.5 pr-4 max-w-xs">
                          <button
                            type="button"
                            onClick={() => openTraceDetail(t.id)}
                            className="text-left truncate max-w-xs hover:text-[#2563EB] hover:underline"
                            title={`${t.query}（点击查看分块与重排详情）`}
                          >
                            {t.query}
                          </button>
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums">
                          {t.latencyMs} ms
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums" title={tokens != null ? undefined : "模型未上报 Token 用量"}>
                          {tokens != null ? tokens : "-"}
                        </td>
                        <td className={`py-2.5 pr-4 tabular-nums ${subtleText}`}>
                          {t.chunkIds && t.chunkIds.length > 0
                            ? t.chunkIds.join(", ")
                            : "-"}
                        </td>
                        <td className={`py-2.5 pr-4 whitespace-nowrap tabular-nums ${subtleText}`}>
                          {formatTraceTime(t.createdAt)}
                        </td>
                        <td className="py-2.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openTraceDetail(t.id)}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] hover:text-[#2563EB] text-[11px] whitespace-nowrap"
                            >
                              详情
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEvalFromTrace(t)}
                              disabled={savingTraceId === t.id || !t.chunkIds || t.chunkIds.length === 0}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] hover:text-[#2563EB] disabled:opacity-40 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                              title={
                                t.chunkIds && t.chunkIds.length > 0
                                  ? "一键将该条问答沉淀为评估用例（命中分块默认标注为相关，可在评估历史中复核）"
                                  : "该 Trace 未命中任何分块，无法沉淀为评估用例"
                              }
                            >
                              <Save className="w-3 h-3" />
                              {savingTraceId === t.id ? "沉淀中..." : "沉淀"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>
        {traceDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => setTraceDetail(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Trace 详情"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">
                  Trace 详情
                  {typeof traceDetail.id === "number" && (
                    <span className={`ml-2 text-[11px] font-normal ${subtleText}`}>记录 ID #{traceDetail.id}</span>
                  )}
                </h3>
                <p className={`text-[11px] mt-0.5 ${subtleText}`}>{formatTraceTime(traceDetail.createdAt)}</p>
              </div>
              <button
                type="button"
                onClick={() => setTraceDetail(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭详情"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {traceDetailLoading ? (
              <p className={`text-xs py-6 text-center ${subtleText}`}>加载详情...</p>
            ) : traceDetailError ? (
              <p className="text-xs text-[#DC2626]">{traceDetailError}</p>
            ) : (
              <>
                <div className={`p-3 rounded-xl border border-inherit text-xs leading-relaxed`}>
                  <div className={`text-[11px] mb-1 ${subtleText}`}>用户问题</div>
                  <div className="break-words">{traceDetail.query}</div>
                </div>
                <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums ${subtleText}`}>
                  <div>耗时：{traceDetail.latencyMs} ms</div>
                  <div title={traceTokenTotal(traceDetail) == null ? "模型未上报 Token 用量，无法统计" : undefined}>
                    Token：{traceTokenTotal(traceDetail) ?? "-"}
                  </div>
                  <div className="truncate" title={traceDetail.conversationTitle ?? undefined}>
                    会话：{traceDetail.conversationTitle || (traceDetail.conversationId != null ? `会话 #${traceDetail.conversationId}` : "无")}
                  </div>
                  <div className="truncate" title={traceDetail.kbName ?? undefined}>
                    知识库：{traceDetail.kbName || (traceDetail.kbId != null ? `知识库 #${traceDetail.kbId}` : "未绑定知识库")}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold mb-1.5">命中的分块（{traceDetail.chunkDetails?.length ?? 0}）</div>
                  {traceDetail.chunkDetails && traceDetail.chunkDetails.length > 0 ? (
                    <div className="space-y-1.5">
                      {traceDetail.chunkDetails.map((c) => (
                        <div key={c.chunkId} className={`p-2.5 rounded-xl border text-[11px] ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            {c.missing ? (
                              <>
                                <span className="font-medium">已删除的分块</span>
                                <span className={`text-[#DC2626]`}>（分块已失效/被删除）</span>
                                <span className={`font-mono ${subtleText}`}>ID #{c.chunkId}</span>
                              </>
                            ) : (
                              <>
                                <span className="font-medium">{c.fileName || "未知文档"}</span>
                                {c.chunkIndex != null && <span className={subtleText}>{`· 第 ${c.chunkIndex + 1} 片`}</span>}
                                <span className={`font-mono ${subtleText}`}>分块 ID #{c.chunkId}</span>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className={`text-[11px] ${subtleText}`}>本次问答未命中任何知识库分块。</p>
                  )}
                </div>
                {traceDetail.rerankScores && traceDetail.rerankScores.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold mb-1.5">重排 / 召回得分</div>
                    <div className="overflow-x-auto rounded-xl border border-inherit">
                      <table className="w-full min-w-[420px] text-left text-[11px] tabular-nums">
                        <thead>
                          <tr className={`border-b border-inherit ${subtleText}`}>
                            {Array.from(
                              new Set(traceDetail.rerankScores.flatMap((row) => Object.keys(row)))
                            ).map((key) => (
                              <th key={key} className="py-2 px-2.5 font-medium whitespace-nowrap">
                                {key === "chunkId" ? "分块" : key === "score" ? "得分" : key === "index" ? "序号" : key}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-inherit">
                          {traceDetail.rerankScores.map((row, idx) => {
                            const keys = Array.from(
                              new Set(traceDetail.rerankScores!.flatMap((item) => Object.keys(item)))
                            );
                            return (
                              <tr key={idx}>
                                {keys.map((key) => (
                                  <td key={key} className="py-1.5 px-2.5 whitespace-nowrap">
                                    {formatScoreCell(row[key])}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {batchDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => setBatchDetail(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="评测批次明细"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">#{batchDetail.id} {batchDetail.name}</h3>
                <p className={`text-[11px] mt-0.5 ${subtleText}`}>
                  Top-{batchDetail.topK} · {batchDetail.itemCount} 题 · Precision@{batchDetail.topK}{" "}
                  {batchDetail.avgPrecision != null ? `${(batchDetail.avgPrecision * 100).toFixed(1)}%` : "--"} · MRR{" "}
                  {batchDetail.avgMrr != null ? batchDetail.avgMrr.toFixed(2) : "--"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchDetail(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭批次明细"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {batchDetail.items && batchDetail.items.length > 0 ? (
              <div className="space-y-1.5">
                {batchDetail.items.map((it) => (
                  <div key={it.id} className={`p-2.5 rounded-xl border text-[11px] ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
                    <div className="font-medium break-words">{it.query}</div>
                    <div className={`mt-0.5 tabular-nums ${subtleText}`}>
                      Precision {it.precisionK != null ? `${(it.precisionK * 100).toFixed(0)}%` : "--"} · MRR{" "}
                      {it.mrr != null ? it.mrr.toFixed(2) : "--"} · 期望 [{it.expectedChunkIds.join(", ") || "-"}] · 命中 [
                      {it.hitChunkIds.join(", ") || "-"}]
                    </div>
                    {it.stale && (
                      <div className="mt-1 text-amber-600 dark:text-amber-400">
                        期望分块 ID 已失效：{(it.staleExpectedChunkIds ?? []).join(", ")}（文档重建/删除后分块不存在）
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className={`text-xs ${subtleText}`}>该批次没有逐题记录。</p>
            )}
          </div>
        </div>
      )}

      {/* M-10：评估历史记录 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Save className="w-4 h-4 text-[#2563EB]" />
              <span>评估历史（已沉淀 {evals.length} 条）</span>
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportEvals("json")}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportEvals("csv")}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>
          {evalsLoading ? (
            <p className={`text-xs py-3 text-center ${subtleText}`}>加载评估历史...</p>
          ) : evals.length === 0 ? (
            <p className={`text-xs py-3 text-center ${subtleText}`}>
              暂无评估记录。执行检索并标注相关性后，点击「保存评估」即可沉淀结果。
            </p>
          ) : (
            <div className="space-y-2">
              {evals.map((e) => (
                <div
                  key={e.id}
                  className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                    darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{e.query}</div>
                    <div className={`text-[11px] tabular-nums mt-0.5 ${subtleText}`}>
                      Top-{e.topK} · Precision {(e.precisionK != null ? (e.precisionK * 100).toFixed(0) : "--")}%
                      · MRR {e.mrr != null ? e.mrr.toFixed(2) : "--"} ·{" "}
                      {e.annotations?.length ?? 0} 条标注 · {formatDateTime(e.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEvalEdit(e)}
                      className="p-1.5 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors"
                      aria-label="查看与编辑评估用例"
                      title="查看详情 / 复核并调整标注"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEvalDeleteTarget(e)}
                      className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors"
                      aria-label="删除评估记录"
                      title="删除评估记录"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        {/* 批量回归评测 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Play className="w-4 h-4 text-[#2563EB]" />
              <span>批量回归评测</span>
            </h2>
            <button
              type="button"
              onClick={loadBatches}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              刷新
            </button>
          </div>
          <p className={`text-[11px] ${subtleText}`}>
            每行一条问题，格式：<code className="font-mono">问题|期望分块ID</code>（分块 ID 用逗号分隔，可留空）。
            系统会按所选 Top-K 逐题执行检索并计算 Precision@K（命中期望分块数 / 期望分块数）与 MRR，用于版本间回归对比。
          </p>
          {!selectedKbId && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              尚未选择知识库：请先在上方「单点知识库检索调试」选择知识库后再运行回归，否则无法计算检索指标。
            </p>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 space-y-2">
              <textarea
                value={batchInput}
                onChange={(e) => setBatchInput(e.target.value)}
                rows={6}
                placeholder={"差旅报销标准是多少？|101,102\n入职满一年有几天年假？|205\n总结知识库核心内容|"}
                className="w-full px-3 py-2 text-xs rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] font-mono leading-relaxed"
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  placeholder="批次名称（可选）"
                  className="flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
                <label className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <span className={subtleText}>Top-K</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={batchTopK}
                    onChange={(e) => setBatchTopK(Math.max(1, Math.min(20, Number(e.target.value) || 5)))}
                    aria-label="批量回归评测 Top-K"
                    className="w-16 px-2 py-1.5 text-xs rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] text-center tabular-nums"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleRunBatch}
                  disabled={batchRunning}
                  className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  {batchRunning ? "运行中..." : "运行回归"}
                </button>
              </div>
              {batchError && <p className="text-[11px] text-[#DC2626]">{batchError}</p>}
              {batchNotice && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">{batchNotice}</p>
              )}
            </div>
            <div className={`p-3 rounded-xl border space-y-2 ${darkMode ? "bg-[#0F172A]/40 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className="text-[11px] font-medium">批次对比</div>
              <select
                value={leftBatch ?? ""}
                aria-label="基线批次"
                onChange={(e) => setLeftBatch(e.target.value ? Number(e.target.value) : null)}
                className="w-full px-2 py-1.5 text-[11px] rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              >
                <option value="">基线批次</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    #{b.id} {b.name}
                  </option>
                ))}
              </select>
              <select
                value={rightBatch ?? ""}
                aria-label="对比批次"
                onChange={(e) => setRightBatch(e.target.value ? Number(e.target.value) : null)}
                className="w-full px-2 py-1.5 text-[11px] rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              >
                <option value="">对比批次</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    #{b.id} {b.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleCompare}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB]"
              >
                生成对比
              </button>
              {compareResult && (
                <div className="text-[11px] space-y-1.5 tabular-nums">
                  <div className={`${subtleText}`}>
                    基线 #{compareResult.baselineId ?? compareResult.left?.id ?? leftBatch} → 对比 #
                    {compareResult.compareId ?? compareResult.right?.id ?? rightBatch}
                  </div>
                  <div>
                    Precision@K 差值（对比 − 基线）：
                    {formatDelta(compareResult.precisionDelta, 1, "%")}
                  </div>
                  <div>
                    MRR 差值（对比 − 基线）：{formatDelta(compareResult.mrrDelta, 3)}
                  </div>
                  <div
                    className={
                      compareResult.precisionDelta > 1e-9
                        ? "text-[#059669]"
                        : compareResult.precisionDelta < -1e-9
                        ? "text-[#DC2626]"
                        : subtleText
                    }
                  >
                    {compareResult.precisionDelta > 1e-9
                      ? "对比批次效果提升"
                      : compareResult.precisionDelta < -1e-9
                      ? "对比批次效果下降"
                      : "两批次整体持平（差值均为 0）"}
                  </div>
                  {compareResult.items && compareResult.items.length > 0 && (
                    <div className="pt-1 space-y-1 max-h-48 overflow-y-auto">
                      <div className={`text-[10px] font-medium ${subtleText}`}>逐题变化（仅显示有差异的题目）</div>
                      {compareResult.items
                        .filter((it) => it.status !== "same")
                        .map((it, idx) => (
                          <div key={`${it.query}-${idx}`} className="rounded-md border border-inherit px-2 py-1">
                            <div className="truncate" title={it.query}>{it.query}</div>
                            <div className="flex items-center flex-wrap gap-1 text-[10px]">
                              <span
                                className={
                                  it.status === "improved" || it.status === "added"
                                    ? "text-[#059669]"
                                    : it.status === "regressed" || it.status === "removed"
                                    ? "text-[#DC2626]"
                                    : subtleText
                                }
                              >
                                {it.status === "improved"
                                  ? "↑ 提升"
                                  : it.status === "regressed"
                                  ? "↓ 下降"
                                  : it.status === "added"
                                  ? "+ 新增题"
                                  : it.status === "removed"
                                  ? "− 移除题"
                                  : "持平"}
                              </span>
                              {it.precisionDelta != null && (
                                <span className={subtleText}>
                                  P {formatDelta(it.precisionDelta, 0, "%")}
                                </span>
                              )}
                              {it.mrrDelta != null && (
                                <span className={subtleText}>
                                  MRR {formatDelta(it.mrrDelta, 2)}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      {compareResult.items.every((it) => it.status === "same") && (
                        <div className={subtleText}>逐题结果完全一致</div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {batches.length === 0 ? (
            <p className={`text-xs py-3 text-center ${subtleText}`}>暂无回归批次，运行一次后在此查看趋势。</p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-end gap-1 h-20">
                {batches
                  .slice()
                  .reverse()
                  .map((b) => (
                    <div
                      key={b.id}
                      className="flex-1 min-w-[6px] rounded-t bg-[#2563EB]/70"
                      style={{ height: `${b.avgPrecision == null ? 2 : Math.max(4, b.avgPrecision * 100)}%` }}
                      title={`#${b.id} ${b.name}：Precision ${b.avgPrecision != null ? `${(b.avgPrecision * 100).toFixed(1)}%` : "--（期望分块留空，未计入均值）"} · MRR ${b.avgMrr != null ? b.avgMrr.toFixed(2) : "--"}`}
                    />
                  ))}
              </div>
              <div className="space-y-1.5">
                {batches.map((b) => (
                  <div
                    key={b.id}
                    className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                      darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">
                        #{b.id} {b.name}
                      </div>
                      <div className={`text-[10px] mt-0.5 tabular-nums ${subtleText}`}>
                        {b.itemCount} 题 · Precision{" "}
                        {b.avgPrecision != null ? `${(b.avgPrecision * 100).toFixed(1)}%` : "--"} · MRR{" "}
                        {b.avgMrr != null ? b.avgMrr.toFixed(2) : "--"} · {formatDateTime(b.createdAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openBatchDetail(b.id)}
                        disabled={batchDetailLoading}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] whitespace-nowrap disabled:opacity-50"
                      >
                        明细
                      </button>
                      <button
                        type="button"
                        onClick={() => setBatchDeleteTarget(b)}
                        className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] shrink-0"
                        aria-label={`删除批次 ${b.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
      {evalEdit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => !evalEditBusy && setEvalEdit(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="编辑评估用例"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">评估用例详情与标注复核</h3>
                <p className={`text-[11px] mt-0.5 ${subtleText}`}>
                  记录 #{evalEdit.id} · 创建于 {formatDateTime(evalEdit.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !evalEditBusy && setEvalEdit(null)}
                disabled={evalEditBusy}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 disabled:opacity-40"
                aria-label="关闭评估编辑"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <label htmlFor="eval-edit-query" className={`block text-[11px] ${subtleText}`}>
                问题内容
              </label>
              <textarea
                id="eval-edit-query"
                value={evalEditQuery}
                onChange={(e) => setEvalEditQuery(e.target.value)}
                rows={2}
                disabled={evalEditBusy}
                className="w-full px-3 py-2 text-xs rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
              <div className="flex items-center gap-2 text-[11px]">
                <label htmlFor="eval-edit-topk" className={subtleText}>Top-K</label>
                <input
                  id="eval-edit-topk"
                  type="number"
                  min={1}
                  max={20}
                  value={evalEditTopK}
                  disabled={evalEditBusy}
                  onChange={(e) => setEvalEditTopK(Math.max(1, Math.min(20, Number(e.target.value) || 5)))}
                  className="w-16 px-2 py-1 text-xs rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] text-center tabular-nums"
                />
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold mb-1.5">分块相关性标注（{evalEditAnns.length} 条）</div>
              {evalEditAnns.length === 0 ? (
                <p className={`text-[11px] ${subtleText}`}>该记录暂无分块标注，保存后将保持为空。</p>
              ) : (
                <div className="space-y-1.5">
                  {evalEditAnns.map((ann, idx) => (
                    <div
                      key={`${ann.chunkId}-${idx}`}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-[11px] ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}
                    >
                      <span className="font-mono">分块 ID #{ann.chunkId}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={evalEditBusy}
                          onClick={() =>
                            setEvalEditAnns((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, relevant: true } : item))
                            )
                          }
                          className={`px-2 py-1 rounded-md border text-[11px] transition-colors disabled:opacity-50 ${
                            ann.relevant
                              ? "bg-emerald-600 text-white border-emerald-600"
                              : "border-slate-300 dark:border-slate-700 hover:border-emerald-500"
                          }`}
                        >
                          相关
                        </button>
                        <button
                          type="button"
                          disabled={evalEditBusy}
                          onClick={() =>
                            setEvalEditAnns((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, relevant: false } : item))
                            )
                          }
                          className={`px-2 py-1 rounded-md border text-[11px] transition-colors disabled:opacity-50 ${
                            !ann.relevant
                              ? "bg-rose-600 text-white border-rose-600"
                              : "border-slate-300 dark:border-slate-700 hover:border-rose-500"
                          }`}
                        >
                          不相关
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <p className={`text-[11px] mt-2 ${subtleText}`}>
                保存时将按当前标注重新计算 Precision@K 与 MRR。
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={evalEditBusy}
                onClick={() => setEvalEdit(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs disabled:opacity-40"
              >
                取消
              </button>
              <button
                type="button"
                disabled={evalEditBusy}
                onClick={handleSaveEvalEdit}
                className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {evalEditBusy ? "保存中..." : "保存修改"}
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={!!evalDeleteTarget}
        title="删除评估记录"
        description={
          evalDeleteTarget
            ? `确定删除评估用例「${evalDeleteTarget.query.slice(0, 40)}${evalDeleteTarget.query.length > 40 ? "…" : ""}」吗？删除后无法恢复。`
            : ""
        }
        confirmLabel="删除"
        danger
        busy={evalDeleteBusy}
        onCancel={() => !evalDeleteBusy && setEvalDeleteTarget(null)}
        onConfirm={() => {
          if (evalDeleteTarget) void handleDeleteEval(evalDeleteTarget.id);
        }}
      />
      <ConfirmDialog
        open={!!batchDeleteTarget}
        title="删除评测批次"
        description={
          batchDeleteTarget
            ? `确定删除回归批次「${batchDeleteTarget.name}」及其全部逐题结果吗？用于对比的基线数据将一并移除，且无法恢复。`
            : ""
        }
        confirmLabel="删除"
        danger
        busy={batchDeleteBusy}
        onCancel={() => !batchDeleteBusy && setBatchDeleteTarget(null)}
        onConfirm={() => {
          if (batchDeleteTarget) void handleDeleteBatch(batchDeleteTarget.id);
        }}
      />
    </div>
  );
}
