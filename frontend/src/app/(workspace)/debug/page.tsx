"use client";

import React, { useEffect, useState } from "react";
import { Activity, Check, Copy, Download, Menu, Pencil, Play, RefreshCw, Save, Search, Trash2, X } from "lucide-react";
import { api, AiProviderStatus, EvalAnnotation, EvalBatch, EvalBatchCompareItem, RagEval, RagTrace, SearchDebugChunk, SearchDebugResponse } from "../../../lib/api";
import { formatDateTime, formatExportTime, localDateStamp, localTimezoneLabel, toLocalIso } from "../../../lib/time";
import { csvLine } from "../../../lib/csv";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AsyncListState } from "../../../components/AsyncListState";
import { computeEvalMetrics } from "../../../lib/evalMetrics";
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
    tenantRole,
    selectedKbId,
    setSelectedKbId,
    setSidebarOpen,
    showToast,
  } = useWorkspaceStore();
  const isViewer = tenantRole === "VIEWER";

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
  const [selectedChunkIds, setSelectedChunkIds] = useState<number[]>([]);
  const [copiedChunkId, setCopiedChunkId] = useState<number | null>(null);
  /** Trace 转评测草稿（不自动标满分，手动逐条标注后再保存） */
  const [draft, setDraft] = useState<{
    kbId: number;
    query: string;
    topK: number;
    orderedIds: number[];
    labels: Record<number, boolean | null>;
  } | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  const [traces, setTraces] = useState<RagTrace[]>([]);
  const [tracesLoading, setTracesLoading] = useState(false);
  const [tracesError, setTracesError] = useState<string | null>(null);
  const [traceDeleteTarget, setTraceDeleteTarget] = useState<RagTrace | null>(null);
  const [traceDeleteBusy, setTraceDeleteBusy] = useState(false);
  const [clearTracesOpen, setClearTracesOpen] = useState(false);
  const [clearTracesBusy, setClearTracesBusy] = useState(false);
  const [clearAllTenant, setClearAllTenant] = useState(false);

  // M-10：评估记录历史
  const [evals, setEvals] = useState<RagEval[]>([]);
  const [evalsLoading, setEvalsLoading] = useState(false);
  const [evalsError, setEvalsError] = useState<string | null>(null);

  // 批量回归评测
  const [batches, setBatches] = useState<EvalBatch[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesError, setBatchesError] = useState<string | null>(null);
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
      setEvalsError(null);
    } catch (err) {
      setEvalsError(err instanceof Error ? err.message : "加载评估历史失败");
    } finally {
      setEvalsLoading(false);
    }
  }

  useEffect(() => {
    loadEvals();
    loadBatches();
  }, []);

  async function loadBatches() {
    setBatchesLoading(true);
    try {
      const list = await api.listEvalBatches();
      setBatches(Array.isArray(list) ? list : []);
      setBatchesError(null);
    } catch (err) {
      setBatchesError(err instanceof Error ? err.message : "加载回归批次失败");
    } finally {
      setBatchesLoading(false);
    }
  }

  async function handleRunBatch() {
    if (isViewer) { showToast("只读成员（VIEWER）不能修改团队共享评估数据", "error"); return; }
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
    } finally {
      setTracesLoading(false);
    }
  }

  useEffect(() => {
    loadTraces();
  }, []);

  /** P1-08：Trace 转为未标注评测草稿，绝不硬编码满分；手动标注确认后才写库 */
  function handleTraceToDraft(t: RagTrace) {
    if (t.kbId == null) {
      setQuery(t.query);
      showToast("该 Trace 关联的知识库已删除或未绑定，请先在上方手动选择有效知识库后再转草稿", "error");
      return;
    }
    const ids = (t.retrievedChunkIds && t.retrievedChunkIds.length > 0 ? t.retrievedChunkIds : t.chunkIds) ?? [];
    if (ids.length === 0) {
      showToast("该 Trace 没有命中的分块，无法生成评测草稿", "error");
      return;
    }
    setDraft({
      kbId: t.kbId,
      query: t.query,
      topK: Math.max(1, Math.min(20, ids.length)),
      orderedIds: ids,
      labels: {},
    });
    showToast("已载入问题与候选分块到评测草稿，请逐条标注相关/不相关后手动保存（不会自动写入满分）", "info");
    setTimeout(() => {
      document.getElementById("eval-draft-card")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  }

  async function handleSaveDraft() {
    if (isViewer) { showToast("只读成员（VIEWER）不能修改团队共享评估数据", "error"); return; }
    if (!draft || savingDraft) return;
    const k = Math.max(1, Math.min(20, Number(draft.topK) || 5));
    const anns: EvalAnnotation[] = [];
    for (const id of draft.orderedIds.slice(0, k)) {
      const val = draft.labels[id];
      if (val === true || val === false) anns.push({ chunkId: id, relevant: val });
    }
    if (!draft.query.trim()) {
      showToast("请输入问题内容", "error");
      return;
    }
    if (anns.length === 0) {
      showToast("请先标注至少一条候选分块为相关或不相关", "error");
      return;
    }
    const relevantIds = anns.filter((a) => a.relevant).map((a) => a.chunkId);
    const m = computeEvalMetrics(k, draft.orderedIds, relevantIds);
    setSavingDraft(true);
    try {
      await api.saveEvaluation({
        kbId: draft.kbId,
        query: draft.query.trim(),
        topK: k,
        annotations: anns,
        precisionK: m.precisionK,
        mrr: m.mrr,
        retrievedChunkIds: draft.orderedIds,
      });
      setDraft(null);
      showToast("评估用例已保存", "success");
      await loadEvals();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存评估失败", "error");
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleConfirmDeleteTrace() {
    if (!traceDeleteTarget || traceDeleteBusy) return;
    setTraceDeleteBusy(true);
    try {
      await api.deleteTrace(traceDeleteTarget.id);
      setTraces((prev) => prev.filter((t) => t.id !== traceDeleteTarget.id));
      if (traceDetail && String(traceDetail.id) === String(traceDeleteTarget.id)) setTraceDetail(null);
      setTraceDeleteTarget(null);
      showToast("链路记录已删除", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除链路记录失败", "error");
    } finally {
      setTraceDeleteBusy(false);
    }
  }

  async function handleConfirmClearTraces() {
    if (clearTracesBusy) return;
    setClearTracesBusy(true);
    try {
      const res = await api.deleteMyTraces(clearAllTenant);
      const deleted = typeof res === "number" ? res : res && typeof res.deleted === "number" ? res.deleted : undefined;
      setTraces([]);
      setClearTracesOpen(false);
      showToast(deleted != null ? `已清理 ${deleted} 条链路记录` : "链路记录已清理", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "清理链路记录失败", "error");
    } finally {
      setClearTracesBusy(false);
    }
  }

  function handleExportTraceJson(t: RagTrace) {
    const blob = new Blob([JSON.stringify(t, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trace-${t.id}.json`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    showToast(`已导出 Trace #${t.id} JSON`, "success");
  }

  /** M-10：保存当前评估结果 */
  async function handleSaveEval() {
    if (isViewer) { showToast("只读成员（VIEWER）不能修改团队共享评估数据", "error"); return; }
    const annotated = chunks.filter((c) => relevanceMap[c.chunkId] !== undefined && relevanceMap[c.chunkId] !== null);
    if (annotated.length === 0 || !query.trim()) {
      showToast("请先执行检索并标注至少一条相关性结果", "error");
      return;
    }
    const orderedIds = chunks.map((c) => c.chunkId);
    const relevantIds = annotated.filter((c) => relevanceMap[c.chunkId] === true).map((c) => c.chunkId);
    const m = computeEvalMetrics(topK, orderedIds, relevantIds);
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
        precisionK: m.precisionK,
        mrr: m.mrr,
        retrievedChunkIds: orderedIds,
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
    if (isViewer) { showToast("只读成员（VIEWER）不能修改团队共享评估数据", "error"); return; }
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
    const orderedIds =
      evalEdit.retrievedChunkIds && evalEdit.retrievedChunkIds.length > 0
        ? evalEdit.retrievedChunkIds
        : evalEditAnns.map((a) => a.chunkId);
    const relevantIds = evalEditAnns.filter((a) => a.relevant).map((a) => a.chunkId);
    const m = computeEvalMetrics(normalizedTopK, orderedIds, relevantIds);
    setEvalEditBusy(true);
    try {
      const updated = await api.updateEvaluation(evalEdit.id, {
        query: trimmed,
        topK: normalizedTopK,
        annotations: evalEditAnns,
        precisionK: m.precisionK,
        mrr: m.mrr,
        retrievedChunkIds: orderedIds,
      });
      setEvals((prev) =>
        prev.map((item) =>
          item.id === evalEdit.id
            ? {
                ...item,
                query: updated?.query ?? trimmed,
                topK: updated?.topK ?? normalizedTopK,
                annotations: updated?.annotations ?? evalEditAnns,
                precisionK: updated?.precisionK ?? m.precisionK,
                mrr: updated?.mrr !== undefined ? updated.mrr : m.mrr,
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
      setSelectedChunkIds([]);
      setLatencyMs(res.latencyMs ?? Math.round(performance.now() - start));
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "检索调试失败");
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

          {appliedConfig && (appliedConfig.lexicalFallback || appliedConfig.rerankMode === "lexical") && (
            <div role="status" className="p-3.5 rounded-xl border-2 border-amber-500/50 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 space-y-1">
              <div className="font-semibold">词法兜底降级中（非神经语义重排）</div>
              <p className="leading-relaxed">
                当前未使用 cross-encoder 语义重排模型，而是使用关键词重叠与向量融合分进行词法兜底重排。语义相近但字面不同的表达可能排序靠后，解读下方得分时请注意这一降级状态。
              </p>
            </div>
          )}
          {chunks.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/5 text-xs">
                <span className="font-medium">已勾选 {selectedChunkIds.length} 个分块</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={selectedChunkIds.length === 0}
                    onClick={() => setSelectedChunkIds([])}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] disabled:opacity-40"
                  >
                    清空勾选
                  </button>
                  <button
                    type="button"
                    disabled={selectedChunkIds.length === 0}
                    onClick={() => {
                      if (!selectedKbId) {
                        showToast("请先选择知识库", "error");
                        return;
                      }
                      const orderedSelected = chunks.map((c) => c.chunkId).filter((id) => selectedChunkIds.includes(id));
                      const q = query.trim() || "未命名问题";
                      const line = `${q}|${orderedSelected.join(",")}`;
                      setBatchInput((prev) => (prev.trim() ? `${prev.replace(/\s+$/, "")}\n${line}` : line));
                      showToast("已生成回归用例行，可直接修改问题或继续添加后运行批量回归", "success");
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-[11px] font-medium disabled:opacity-40"
                    title="将勾选的真实全局分块 ID 自动填入下方批量回归输入框"
                  >
                    用勾选的 ID 生成回归用例
                  </button>
                </div>
              </div>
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
                const relevantIds = chunks.filter((c) => relevanceMap[c.chunkId] === true).map((c) => c.chunkId);
                const m = computeEvalMetrics(topK, chunks.map((c) => c.chunkId), relevantIds);
                const annotatedPrecision = annotated.length > 0 ? m.hitCount / annotated.length : null;
                const unlabeledInK = chunks.slice(0, topK).filter((c) => relevanceMap[c.chunkId] == null).length;
                return (
                  <div className="px-3 py-2.5 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/20 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[#2563EB]">TopK 统一口径：已标注 {annotated.length} 条</span>
                      <div className="flex flex-wrap items-center gap-4 tabular-nums">
                        <span>Precision@{topK}: {annotated.length > 0 ? `${Math.round(m.precisionK * 100)}%` : "--"}</span>
                        <span>MRR: {annotated.length > 0 ? m.mrr.toFixed(2) : "--"}</span>
                        <button
                          type="button"
                          onClick={handleSaveEval}
                          disabled={isViewer || savingEval || annotated.length === 0}
                          className="px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                          title={isViewer ? "只读成员（VIEWER）不能修改团队共享评估数据" : "将本次标注与统一口径指标保存到评估历史"}
                        >
                          <Save className="w-3 h-3" />
                          {savingEval ? "保存中..." : "保存评估"}
                        </button>
                      </div>
                    </div>
                    <div className={`text-[11px] ${subtleText} flex flex-wrap items-center gap-x-4 gap-y-0.5`}>
                      <span title="辅助参考口径：前 K 命中相关数 ÷ 已标注条数（标注含相关与不相关）；与主指标 Precision@K 不同，后者分母固定为 K">已标注项准确率（辅助参考：前 K 命中数 ÷ 标注条数）：{annotatedPrecision !== null ? `${Math.round(annotatedPrecision * 100)}%` : "--"}</span>
                    </div>
                    <p className={`text-[10px] leading-relaxed ${subtleText}`}>
                      统一口径：每题 Precision@K = 前 K 条命中中的期望分块数 ÷ K（分母固定为 TopK，不按期望条数或实返条数缩减）；MRR = 首个命中期望分块的名次倒数。批次取各题平均。
                    </p>
                    {unlabeledInK > 0 && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-400">尚有槽位未标注，未标注槽位在 Precision@K 中按未命中计入</p>
                    )}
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
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedChunkIds.includes(c.chunkId)}
                        onChange={() =>
                          setSelectedChunkIds((prev) =>
                            prev.includes(c.chunkId) ? prev.filter((id) => id !== c.chunkId) : [...prev, c.chunkId]
                          )
                        }
                        aria-label={`勾选分块 ${c.chunkId} 用于生成回归用例`}
                        className="accent-[#2563EB] w-3.5 h-3.5"
                      />
                      <span className={`font-semibold tabular-nums ${belowThreshold ? "text-slate-400" : "text-[#2563EB]"}`}>
                        #{idx + 1} ·{" "}
                        {c.chunkIndex != null ? `第 ${c.chunkIndex + 1} 块` : `Chunk #${c.chunkId}`}
                        {` · 文档 #${c.docId}`}
                        {c.fileName ? ` (${c.fileName})` : ""}
                      </span>
                      <code className="px-1.5 py-0.5 rounded bg-slate-500/10 font-mono text-[10px]" data-no-i18n>
                        {`全局 ID #${c.chunkId}`}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(String(c.chunkId)).then(() => {
                            setCopiedChunkId(c.chunkId);
                            setTimeout(() => setCopiedChunkId((cur) => (cur === c.chunkId ? null : cur)), 1500);
                          }).catch(() => showToast("复制失败，请手动复制", "error"));
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px] hover:text-[#2563EB]"
                        title="复制全局分块 ID"
                        aria-label={`复制分块 ID ${c.chunkId}`}
                      >
                        {copiedChunkId === c.chunkId ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedChunkId === c.chunkId ? "已复制" : "复制 ID"}</span>
                      </button>
                    </div>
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
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setClearAllTenant(false);
                  setClearTracesOpen(true);
                }}
                disabled={traces.length === 0}
                className="px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs disabled:opacity-40"
              >
                清空我的链路记录
              </button>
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
          </div>
          <p className={`text-[11px] leading-relaxed ${subtleText}`}>
            可见范围：普通成员仅可查看本人的链路记录，租户所有者/管理员可审计查看本租户记录，跨租户不可见。记录含提问原文与答案摘要，默认保留 30 天后自动清理（管理员可在系统配置调整保留天数）。
          </p>
          <p className={`text-[11px] leading-relaxed ${subtleText}`}>
            Token 总量包含模型输入（系统提示词 + 多轮历史上下文 + 工具 Schema 定义 + 引用文档全文）与输出，因此短问题也可能消耗数千至上万 Token。
          </p>

          <AsyncListState
            loading={tracesLoading}
            error={tracesError}
            hasData={traces.length > 0}
            isEmpty={traces.length === 0}
            onRetry={loadTraces}
            emptyNode={
              <p className={`text-xs py-4 text-center ${subtleText}`}>
                暂无 RAG Trace 记录。Traces 仅记录问答链路，检索调试不会写入；可去问答页提问后刷新查看。
              </p>
            }
          >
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
                    <th className="py-2.5 font-medium">评测草稿 / 操作</th>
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
                          {t.userId != null && (tenantRole === "OWNER" || tenantRole === "ADMIN") && (
                            <div className={`text-[10px] ${subtleText}`}>{`用户 #${t.userId}`}</div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums">
                          {t.latencyMs} ms
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums" title="Token 总量包含模型输入（系统提示词 + 多轮历史上下文 + 工具 Schema 定义 + 引用文档全文）与输出（含上下文）">
                          {tokens != null ? tokens : "-"}
                          {tokens != null && <span className={`ml-1 text-[10px] ${subtleText}`}>含上下文</span>}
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
                              onClick={() => handleTraceToDraft(t)}
                              disabled={t.kbId == null || !(t.chunkIds && t.chunkIds.length > 0)}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] hover:text-[#2563EB] disabled:opacity-40 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                              title={
                                t.kbId == null
                                  ? "该 Trace 关联的知识库已删除或未绑定，请先在上方手动选择有效知识库后再转草稿"
                                  : t.chunkIds && t.chunkIds.length > 0
                                  ? "将问题与候选分块载入未标注评测草稿，手动标注后再保存（不自动写满分）"
                                  : "该 Trace 未命中任何分块，无法生成评测草稿"
                              }
                            >
                              <Save className="w-3 h-3" />
                              转评测草稿
                            </button>
                            <button
                              type="button"
                              onClick={() => setTraceDeleteTarget(t)}
                              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-rose-500/10 hover:text-rose-500 text-slate-400"
                              title="删除此条链路记录"
                              aria-label={`删除链路记录 ${t.id}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AsyncListState>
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
                  <div className="col-span-2" title="Token 总量包含模型输入（系统提示词 + 多轮历史上下文 + 工具 Schema 定义 + 引用文档全文）与输出，因此短问题也可能消耗数千至上万 Token。">
                    Token：{traceTokenTotal(traceDetail) ?? "-"}
                    {traceTokenTotal(traceDetail) != null && `（含上下文${traceDetail.promptTokens != null ? ` · 输入 ${traceDetail.promptTokens}` : ""}${traceDetail.completionTokens != null ? ` · 输出 ${traceDetail.completionTokens}` : ""}）`}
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
                {(() => {
                  const toolCalls: Array<Record<string, unknown>> | null =
                    traceDetail.toolCalls ??
                    (() => {
                      if (!traceDetail.toolCallsJson) return null;
                      try {
                        const parsed = JSON.parse(traceDetail.toolCallsJson);
                        return Array.isArray(parsed) ? parsed : null;
                      } catch {
                        return null;
                      }
                    })();
                  return (
                    <div className="space-y-3 text-xs">
                      <div className="p-3 rounded-xl border border-inherit space-y-1">
                        <div className="font-semibold mb-1">耗时拆分 / 时间线</div>
                        <div className={`tabular-nums ${subtleText}`}>
                          总耗时：{traceDetail.latencyMs} ms · 检索耗时：{traceDetail.retrievalMs != null ? `${traceDetail.retrievalMs} ms` : "未采集（历史记录）"} · 首字延迟：{traceDetail.ttftMs != null ? `${traceDetail.ttftMs} ms` : "未采集（历史记录）"}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl border border-inherit space-y-1">
                        <div className="font-semibold">答案摘要</div>
                        <p className={`leading-relaxed whitespace-pre-wrap ${traceDetail.answerPreview ? "" : subtleText}`}>
                          {traceDetail.answerPreview || "未采集（历史记录）"}
                        </p>
                      </div>
                      <div className="p-3 rounded-xl border border-inherit space-y-1.5">
                        <div className="font-semibold">工具调用记录（{toolCalls?.length ?? 0}）</div>
                        {toolCalls && toolCalls.length > 0 ? (
                          toolCalls.map((tc, i) => (
                            <div key={i} className={`p-2 rounded-lg border text-[11px] font-mono break-all ${darkMode ? "border-slate-800" : "border-slate-200"}`}>
                              <div className="font-semibold">{String(tc.name ?? tc.toolName ?? "工具")}</div>
                              {tc.arguments != null && <div className={subtleText}>入参：{String(tc.arguments)}</div>}
                              {tc.result != null && <div className={subtleText}>返回：{String(tc.result).slice(0, 400)}</div>}
                            </div>
                          ))
                        ) : (
                          <p className={`text-[11px] ${subtleText}`}>未采集（历史记录）</p>
                        )}
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleExportTraceJson(traceDetail)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          导出此条 JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => setTraceDeleteTarget(traceDetail)}
                          className="px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 text-xs"
                        >
                          删除链路记录
                        </button>
                      </div>
                    </div>
                  );
                })()}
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

      {draft && (() => {
        const k = Math.max(1, Math.min(20, draft.topK || 5));
        const labeledCount = draft.orderedIds.slice(0, k).filter((id) => draft.labels[id] === true || draft.labels[id] === false).length;
        const relevantIds = draft.orderedIds.filter((id) => draft.labels[id] === true);
        const m = computeEvalMetrics(k, draft.orderedIds, relevantIds);
        const unlabeledSlots = Math.max(0, Math.min(k, draft.orderedIds.length) - labeledCount);
        return (
          <section id="eval-draft-card" className={`p-5 rounded-2xl border-2 border-[#2563EB]/40 space-y-3 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">评测草稿（未保存 · 不自动标满分）</h2>
              <button type="button" onClick={() => setDraft(null)} className={`text-xs ${subtleText} hover:text-[#2563EB]`}>关闭</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
              <label className="sm:col-span-3 text-xs space-y-1">
                <span className={subtleText}>问题</span>
                <input value={draft.query} onChange={(e) => setDraft({ ...draft, query: e.target.value })} className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
              </label>
              <label className="text-xs space-y-1">
                <span className={subtleText}>TopK (1–20)</span>
                <input type="number" min={1} max={20} value={draft.topK} onChange={(e) => setDraft({ ...draft, topK: Math.max(1, Math.min(20, Number(e.target.value) || 5)) })} className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
              </label>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {draft.orderedIds.map((id, idx) => (
                <div key={id} className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-inherit text-xs">
                  <span className="font-mono tabular-nums">第 {idx + 1} 位 · 分块 ID #{id}{idx >= k ? "（超出 TopK）" : ""}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, labels: { ...draft.labels, [id]: draft.labels[id] === true ? null : true } })}
                      className={`px-2 py-0.5 rounded text-[11px] border ${draft.labels[id] === true ? "bg-emerald-600 text-white border-emerald-600" : "border-slate-300 dark:border-slate-700"}`}
                    >相关</button>
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, labels: { ...draft.labels, [id]: draft.labels[id] === false ? null : false } })}
                      className={`px-2 py-0.5 rounded text-[11px] border ${draft.labels[id] === false ? "bg-rose-600 text-white border-rose-600" : "border-slate-300 dark:border-slate-700"}`}
                    >不相关</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="text-xs tabular-nums flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium">Precision@{k}: {labeledCount > 0 ? `${(m.precisionK * 100).toFixed(1)}%` : "--"}</span>
              <span>MRR: {labeledCount > 0 ? m.mrr.toFixed(2) : "--"}</span>
              <span className={subtleText}>已标注 {labeledCount} 项</span>
            </div>
            {unlabeledSlots > 0 && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">尚有槽位未标注，未标注槽位在 Precision@K 中按未命中计入</p>
            )}
            <p className={`text-[10px] ${subtleText}`}>统一口径：每题 Precision@K = 前 K 条命中中的期望分块数 ÷ K（分母固定为 TopK，不按期望条数或实返条数缩减）；MRR = 首个命中期望分块的名次倒数。批次取各题平均。</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">取消</button>
              <button type="button" onClick={handleSaveDraft} disabled={isViewer || savingDraft || labeledCount === 0} title={isViewer ? "只读成员（VIEWER）不能修改团队共享评估数据" : undefined} className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-medium disabled:opacity-40">
                {savingDraft ? "保存中…" : "手动保存评估"}
              </button>
            </div>
          </section>
        );
      })()}

      {/* M-10：评估历史记录 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Save className="w-4 h-4 text-[#2563EB]" />
              <span>{evalsLoading && evals.length === 0 ? "评估历史（加载中…）" : `评估历史（已沉淀 ${evals.length} 条）`}</span>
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
          <p className={`text-[11px] leading-relaxed ${subtleText}`}>
            统一口径：每题 Precision@K = 前 K 条命中中的期望分块数 ÷ K（分母固定为 TopK，不按期望条数或实返条数缩减）；MRR = 首个命中期望分块的名次倒数。批次取各题平均。
          </p>
          <AsyncListState
            loading={evalsLoading}
            error={evalsError}
            hasData={evals.length > 0}
            isEmpty={evals.length === 0}
            onRetry={loadEvals}
            compact
            emptyNode={
              <p className={`text-xs py-3 text-center ${subtleText}`}>
                暂无评估记录。执行检索并标注相关性后，点击「保存评估」即可沉淀结果。
              </p>
            }
          >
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
                      Top-{e.topK} · Precision@K {(e.precisionK != null ? (e.precisionK * 100).toFixed(1) : "--")}%
                      · MRR {e.mrr != null ? e.mrr.toFixed(2) : "--"} ·{" "}
                      {e.annotatedCount ?? e.annotations?.filter((a) => a.relevant != null).length ?? e.annotations?.length ?? 0} 条标注
                      {e.annotatedPrecision != null ? ` · 已标注项准确率 ${(e.annotatedPrecision * 100).toFixed(0)}%（前K命中÷标注条数，参考）` : ""} · {formatDateTime(e.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEvalEdit(e)}
                      disabled={isViewer}
                      className="p-1.5 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors disabled:opacity-40"
                      aria-label="查看与编辑评估用例"
                      title={isViewer ? "只读成员（VIEWER）不能修改团队共享评估数据" : "查看详情 / 复核并调整标注"}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEvalDeleteTarget(e)}
                      disabled={isViewer}
                      className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors disabled:opacity-40"
                      aria-label="删除评估记录"
                      title={isViewer ? "只读成员（VIEWER）不能修改团队共享评估数据" : "删除评估记录"}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </AsyncListState>
        </section>
        {isViewer && (
          <p role="status" className="text-xs rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300">
            只读成员（VIEWER）不能修改团队共享评估数据（可正常检索调试与查看评估，标注草稿仅本地预览不提交）。
          </p>
        )}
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
            系统会按所选 Top-K 逐题执行检索并计算统一口径 Precision@K 与 MRR（分母固定为 TopK，不按期望条数缩减），用于版本间回归对比。请先从上方检索结果勾选分块，点击「用勾选的 ID 生成回归用例」自动填入，不要照抄虚构 ID。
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
                placeholder={"在此输入问题一|填入真实分块ID（用逗号分隔，可从上方勾选自动填入）\n在此输入问题二|"}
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
                  disabled={isViewer || batchRunning}
                  title={isViewer ? "只读成员（VIEWER）不能修改团队共享评估数据（含批量回归）" : undefined}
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

          <AsyncListState
            loading={batchesLoading}
            error={batchesError}
            hasData={batches.length > 0}
            isEmpty={batches.length === 0}
            onRetry={loadBatches}
            compact
            emptyNode={<p className={`text-xs py-3 text-center ${subtleText}`}>暂无回归批次，运行一次后在此查看趋势。</p>}
          >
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
                        disabled={isViewer}
                        title={isViewer ? "只读成员（VIEWER）不能修改团队共享评估数据" : "删除批次"}
                        className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] shrink-0 disabled:opacity-40"
                        aria-label={`删除批次 ${b.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </AsyncListState>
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
              {(() => {
                const orderedIds =
                  evalEdit.retrievedChunkIds && evalEdit.retrievedChunkIds.length > 0
                    ? evalEdit.retrievedChunkIds
                    : evalEditAnns.map((a) => a.chunkId);
                const relevantIds = evalEditAnns.filter((a) => a.relevant).map((a) => a.chunkId);
                const m = computeEvalMetrics(Math.max(1, Math.min(20, evalEditTopK || 5)), orderedIds, relevantIds);
                return (
                  <p className={`text-[11px] mt-2 tabular-nums ${subtleText}`}>
                    实时预览：Precision@{Math.max(1, Math.min(20, evalEditTopK || 5))} = {(m.precisionK * 100).toFixed(1)}% · MRR = {m.mrr.toFixed(2)}（按统一口径分母 K 实时重算）
                  </p>
                );
              })()}
              <p className={`text-[11px] mt-2 ${subtleText}`}>
                统一口径：每题 Precision@K = 前 K 条命中中的期望分块数 ÷ K（分母固定为 TopK，不按期望条数或实返条数缩减）；MRR = 首个命中期望分块的名次倒数。批次取各题平均。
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
                disabled={isViewer || evalEditBusy}
                title={isViewer ? "只读成员（VIEWER）不能修改团队共享评估数据" : undefined}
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
        open={!!traceDeleteTarget}
        title="删除链路记录"
        description={traceDeleteTarget ? `确定删除 Trace #${traceDeleteTarget.id}（「${traceDeleteTarget.query.slice(0, 30)}${traceDeleteTarget.query.length > 30 ? "…" : ""}」）吗？删除后无法恢复，该操作会写入审计日志。` : ""}
        confirmLabel="删除链路记录"
        danger
        busy={traceDeleteBusy}
        busyLabel="删除中…"
        onConfirm={handleConfirmDeleteTrace}
        onCancel={() => {
          if (!traceDeleteBusy) setTraceDeleteTarget(null);
        }}
      />
      <ConfirmDialog
        open={clearTracesOpen}
        title="清空我的链路记录"
        description={clearAllTenant ? "将清空本租户全部成员的链路记录（仅租户所有者/管理员可用），此操作不可恢复。" : "将清空本人名下的链路调试记录（Traces），不影响聊天记录，此操作不可恢复。"}
        confirmLabel="清空链路记录"
        danger
        busy={clearTracesBusy}
        busyLabel="删除中…"
        onConfirm={handleConfirmClearTraces}
        onCancel={() => {
          if (!clearTracesBusy) setClearTracesOpen(false);
        }}
      >
        {(tenantRole === "OWNER" || tenantRole === "ADMIN") && (
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={clearAllTenant} onChange={(e) => setClearAllTenant(e.target.checked)} className="accent-[#DC2626]" />
            同时清空本租户全部成员的链路记录（管理员/所有者审计权限）
          </label>
        )}
      </ConfirmDialog>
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
