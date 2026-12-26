"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRightLeft,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Menu,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, DeletionImpact, DocumentChunk, fetchDocumentBlob, KbDocument, KnowledgeBase } from "../../../lib/api";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AsyncListState } from "../../../components/AsyncListState";
import { MarkdownView } from "../../../components/MarkdownView";
import { formatExportTime, localDateStamp, localTimezoneLabel } from "../../../lib/time";
import { csvLine } from "../../../lib/csv";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

export default function KnowledgeBasePage() {
  const {
    darkMode,
    language,
    tenantRole,
    knowledgeBases,
    knowledgeBasesLoading,
    knowledgeBasesLoaded,
    knowledgeBasesError,
    selectedKbId,
    setKnowledgeBases,
    setSelectedKbId,
    setSidebarOpen,
    showToast,
    loadKnowledgeBases,
    patchConversationKb,
  } = useWorkspaceStore();
  const isViewer = tenantRole === "VIEWER";
  const isEn = language === "en";

  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [docsError, setDocsError] = useState<string | null>(null);

  const [newKbName, setNewKbName] = useState("");
  const [newKbDesc, setNewKbDesc] = useState("");
  const [newKbChunkSize, setNewKbChunkSize] = useState(500);
  const [newKbChunkOverlap, setNewKbChunkOverlap] = useState(80);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showNewKb, setShowNewKb] = useState(false);
  const [createKbError, setCreateKbError] = useState("");
  /** 新建知识库弹窗可访问性（P2-15）：触发按钮、弹窗容器 ref 用于聚焦首输入 / 焦点陷阱 / 归还焦点 */
  const newKbTriggerRef = useRef<HTMLButtonElement | null>(null);
  const newKbFormRef = useRef<HTMLFormElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [creatingKb, setCreatingKb] = useState(false);
  const [deleteKbBusy, setDeleteKbBusy] = useState(false);
  const [docRenameError, setDocRenameError] = useState("");
  const [docsLoading, setDocsLoading] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);

  // 已有知识库的分块参数编辑（P3-19：创建后仍可调整）
  const [chunkEditKb, setChunkEditKb] = useState<KnowledgeBase | null>(null);
  const [chunkEditSize, setChunkEditSize] = useState(500);
  const [chunkEditOverlap, setChunkEditOverlap] = useState(80);
  const [chunkSaving, setChunkSaving] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<KbDocument | null>(null);
  const [previewChunks, setPreviewChunks] = useState<DocumentChunk[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // 重命名状态（M-8）
  const [editingKbId, setEditingKbId] = useState<number | null>(null);
  const [editingKbName, setEditingKbName] = useState("");
  const [kbRenameError, setKbRenameError] = useState("");
  const [editingDocId, setEditingDocId] = useState<number | null>(null);
  const [editingDocName, setEditingDocName] = useState("");

  // B-12：删除确认
  const [deleteKbTarget, setDeleteKbTarget] = useState<{ id: number; name: string } | null>(null);
  const [kbImpact, setKbImpact] = useState<DeletionImpact | null>(null);
  const [kbImpactLoading, setKbImpactLoading] = useState(false);
  const [kbImpactFailed, setKbImpactFailed] = useState(false);
  const [copiedChunkId, setCopiedChunkId] = useState<number | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<{ id: number; name: string } | null>(null);

  // 文档筛选与批量操作（运维治理）
  const [docFilter, setDocFilter] = useState<"ALL" | "PROCESSING" | "READY" | "FAILED">("ALL");
  const [docKeyword, setDocKeyword] = useState("");
  const [selectedDocIds, setSelectedDocIds] = useState<number[]>([]);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTargetKb, setMoveTargetKb] = useState<number | null>(null);
  const [moveError, setMoveError] = useState("");
  const [chunkProgress, setChunkProgress] = useState("");
  const [overwriteTarget, setOverwriteTarget] = useState<{
    label: string;
    kbId: number;
    file?: File;
    uploadId?: string;
  } | null>(null);
  const [originalPreview, setOriginalPreview] = useState<{ doc: KbDocument; text: string } | null>(null);

  // 新建知识库弹窗：打开时聚焦首个输入、Tab 焦点陷阱、Esc 关闭、关闭后焦点归还触发按钮
  useEffect(() => {
    if (!showNewKb) return;
    const form = newKbFormRef.current;
    if (!form) return;
    const focusables = () =>
      Array.from(
        form.querySelectorAll<HTMLElement>(
          'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href]'
        )
      ).filter((el) => el.offsetParent !== null);
    const timer = window.setTimeout(() => {
      focusables()[0]?.focus();
    }, 0);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setShowNewKb(false);
        newKbTriggerRef.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        const items = focusables();
        if (items.length === 0) return;
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    form.addEventListener("keydown", handleKey);
    return () => {
      window.clearTimeout(timer);
      form.removeEventListener("keydown", handleKey);
      if (newKbTriggerRef.current && document.contains(newKbTriggerRef.current)) {
        newKbTriggerRef.current.focus();
      }
    };
  }, [showNewKb]);


  // P1-6：预览抽屉支持 ESC 关闭，弥补小屏下关闭按钮不明显的问题
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (originalPreview) {
        setOriginalPreview(null);
      } else if (chunkEditKb) {
        setChunkEditKb(null);
      } else if (moveOpen) {
        setMoveOpen(false);
      } else if (previewDoc) {
        setPreviewDoc(null);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [previewDoc, originalPreview, chunkEditKb, moveOpen]);

  const docsLoadFailedRef = useRef(false);
  /** 文档列表是否已完成一次加载：未完成时不要用 0 覆盖服务端统计 */
  const [docsLoaded, setDocsLoaded] = useState(false);
  /** 已加载文档列表对应的知识库 ID，避免切换 KB 时用旧列表覆盖新库统计 */
  const [docsKbId, setDocsKbId] = useState<number | null>(null);
  /** 分片上传取消标记与请求控制器 */
  const uploadAbortRef = useRef(false);
  const uploadControllerRef = useRef<AbortController | null>(null);

  async function loadDocs(kbId: number) {
    setDocsLoading(true);
    try {
      const list = await api.listDocs(kbId);
      docsLoadFailedRef.current = false;
      setDocsError(null);
      setDocs(list);
      setDocsLoaded(true);
      setDocsKbId(kbId);
    } catch (err) {
      // P2-02：加载失败保留旧列表与统计，绝不把 12 篇文档变成「暂无文档」
      const msg = err instanceof Error ? err.message : "加载文档列表失败";
      setDocsError(msg);
      if (!docsLoadFailedRef.current) {
        docsLoadFailedRef.current = true;
        showToast(msg, "error");
      }
    } finally {
      setDocsLoading(false);
    }
  }

  useEffect(() => {
    setDocsLoaded(false);
    setDocsKbId(null);
    setDocsError(null);
    // B12：切换知识库时立即清空旧文档列表，避免新库统计/列表短暂显示上一个库的内容
    setDocs([]);
    setSelectedDocIds([]);
    if (selectedKbId) {
      loadDocs(selectedKbId);
    }
  }, [selectedKbId]);

  // P1-3：文档列表是当前 KB 文档数的权威来源；同时回写知识库卡片，上传/删除后无需刷新
  useEffect(() => {
    if (!selectedKbId || !docsLoaded || docsKbId !== selectedKbId) return;
    setKnowledgeBases(
      knowledgeBases.map((kb) =>
        kb.id === selectedKbId ? { ...kb, documentCount: docs.length } : kb
      )
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs.length, docsLoaded, docsKbId, selectedKbId]);

  useEffect(() => {
    if (!selectedKbId) return;
    const hasPending = docs.some(
      (d) =>
        d.status === "PENDING" ||
        d.status === "PROCESSING" ||
        (d.status as string) === "PARSING" ||
        (d.status as string) === "CHUNKING" ||
        (d.status as string) === "EMBEDDING"
    );
    if (!hasPending) return;
    const timer = setInterval(() => {
      loadDocs(selectedKbId);
    }, 3000);
    return () => clearInterval(timer);
  }, [selectedKbId, docs]);

  // 文档列表刷新后清理已不存在的选中项，避免批量删除误操作
  useEffect(() => {
    setSelectedDocIds((prev) => {
      const next = prev.filter((id) => docs.some((d) => d.id === id));
      return next.length === prev.length ? prev : next;
    });
  }, [docs]);

  async function handleCreateKb(e: React.FormEvent) {
    e.preventDefault();
    setCreateKbError("");
    if (!newKbName.trim()) {
      setCreateKbError(isEn ? "Please enter a knowledge base name" : "请输入知识库名称");
      return;
    }
    if (newKbName.trim().length > 128) {
      setCreateKbError(isEn ? "Name (max 128 characters)" : "名称最长 128 字");
      return;
    }
    // P1-2：创建前即时校验同名知识库，避免请求后才发现 409
    const trimmedName = newKbName.trim();
    if (knowledgeBases.some((kb) => kb.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      const msg = `已存在同名知识库「${trimmedName}」，请更换名称`;
      setCreateKbError(msg);
      return;
    }
    // P1-10：分块参数显式校验，不再静默钳制后保存
    if (!Number.isFinite(newKbChunkSize) || newKbChunkSize < 200 || newKbChunkSize > 2000) {
      setCreateKbError("分块大小需在 200–2000 字符之间");
      return;
    }
    if (
      !Number.isFinite(newKbChunkOverlap) ||
      newKbChunkOverlap < 0 ||
      newKbChunkOverlap > Math.floor(newKbChunkSize / 2)
    ) {
      setCreateKbError(`分块重叠需在 0–${Math.floor(newKbChunkSize / 2)} 之间`);
      return;
    }
    setCreatingKb(true);
    try {
      const kb = await api.createKb(newKbName.trim(), newKbDesc.trim(), newKbChunkSize, newKbChunkOverlap);
      setKnowledgeBases([{ ...kb, documentCount: 0 }, ...knowledgeBases]);
      setSelectedKbId(kb.id);
      setDocs([]);
      setDocsLoaded(true);
      setDocsKbId(kb.id);
      setNewKbName("");
      setNewKbDesc("");
      setShowNewKb(false);
      setShowAdvanced(false);
      // B9：下次打开新建弹窗时恢复默认分块参数，不再沿用上一次的自定义值
      setNewKbChunkSize(500);
      setNewKbChunkOverlap(80);
      showToast(`知识库「${kb.name}」创建成功`, "success");
      // P1-2：与后端列表对齐，避免统计/列表停留在旧值
      loadKnowledgeBases();
    } catch (err) {
      const message = err instanceof Error ? err.message : "创建知识库失败";
      setCreateKbError(message);
      showToast(message);
    } finally {
      setCreatingKb(false);
    }
  }

  /** 允许的文件扩展名白名单（与后端一致）；拖拽上传不受 accept 属性限制，需前置校验（中等 #10） */
  const ALLOWED_EXTS = ["pdf", "docx", "txt", "md", "csv", "json"];

  async function uploadOneFile(file: File, signal?: AbortSignal): Promise<boolean> {
    if (!selectedKbId) return false;
    // P1-2：空文件明确提示，不再静默失败
    if (file.size === 0) {
      showToast(`「${file.name}」是空文件（0 字节），请重新选择`, "error");
      return false;
    }
    // C-1 补充：前置校验扩展名，未上传即拦截（.exe 等超限格式不再浪费上传时间与流量）
    const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
    if (!ALLOWED_EXTS.includes(ext)) {
      showToast(`「${file.name}」是不支持的格式（.${ext || "未知"}），已跳过（支持 pdf/docx/txt/md/csv/json）`, "error");
      return false;
    }
    // 10MB 以上走分片上传（支持断点续传），最大 100MB
    if (file.size > 10 * 1024 * 1024) {
      if (file.size > 100 * 1024 * 1024) {
        showToast(`「${file.name}」超过 100MB 上限，已跳过`, "error");
        return false;
      }
      return uploadChunked(file, selectedKbId, signal);
    }
    try {
      const doc = await api.uploadDoc(selectedKbId, file, false, signal);
      setDocs((prev) => [doc, ...prev]);
      return true;
    } catch (err) {
      if (uploadAbortRef.current || signal?.aborted) {
        return false;
      }
      const raw = err instanceof Error ? err.message : "";
      // 同名文档：引导覆盖更新为新版本
      if (/已存在同名文档|409/.test(raw)) {
        setOverwriteTarget({ label: file.name, kbId: selectedKbId, file });
        return false;
      }
      let message = raw || "未知错误";
      if (/不能为空|empty/i.test(raw)) message = "文件为空，请重新选择非空文件";
      else if (/10MB|大小不能超过/i.test(raw)) message = "超过 10MB 上限";
      else if (/不支持的文件格式/i.test(raw)) message = "格式不支持（支持 pdf/docx/txt/md/csv/json）";
      showToast(`「${file.name}」上传失败：${message}`);
      return false;
    }
  }

  /** 大文件分片上传：4MB/片，失败自动重试，支持刷新后续传；进度定时刷新并支持真正取消 */
  async function uploadChunked(file: File, kbId: number, signal?: AbortSignal): Promise<boolean> {
    const partSize = 4 * 1024 * 1024;
    const totalParts = Math.ceil(file.size / partSize);
    uploadAbortRef.current = false;
    const startedAt = Date.now();
    const formatEta = (seconds: number) => {
      if (!Number.isFinite(seconds) || seconds <= 0) return "";
      if (seconds < 60) return `约剩 ${Math.ceil(seconds)} 秒`;
      return `约剩 ${Math.ceil(seconds / 60)} 分钟`;
    };
    const buildProgressText = (doneParts: number, total: number, extra?: string) => {
      const pct = Math.min(100, Math.round((doneParts / total) * 100));
      const doneBytes = Math.min(file.size, doneParts * partSize);
      const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
      const speed = doneBytes / elapsedSec;
      const remaining = speed > 0 ? (file.size - doneBytes) / speed : NaN;
      const base = `上传中 ${doneParts}/${total}（${pct}%） · ${(doneBytes / 1024 / 1024).toFixed(1)}/${(file.size / 1024 / 1024).toFixed(1)}MB`
        + ` · 已用 ${Math.floor(elapsedSec)}s · ${(speed / 1024 / 1024).toFixed(2)}MB/s`
        + (formatEta(remaining) ? ` · ${formatEta(remaining)}` : "");
      return extra ? `${base} · ${extra}` : base;
    };
    const isCanceled = () => uploadAbortRef.current || !!signal?.aborted;
    let ticker: ReturnType<typeof setInterval> | null = null;
    let doneParts = 0;
    let extraText = "";
    setChunkProgress(`准备上传「${file.name}」（${(file.size / 1024 / 1024).toFixed(1)}MB，共 ${totalParts} 片）...`);
    let session: Awaited<ReturnType<typeof api.resumeChunkedUpload>> = null;
    try {
      session = await api.resumeChunkedUpload(kbId, file.name, file.size);
      if (isCanceled()) {
        showToast(`已取消上传「${file.name}」`, "info");
        return false;
      }
      if (!session) {
        session = await api.initChunkedUpload(kbId, file.name, file.size, totalParts);
      }
      const uploaded = new Set(session.uploadedParts ?? []);
      doneParts = uploaded.size;
      let activeSessionId = session.uploadId;
      setChunkProgress(buildProgressText(doneParts, totalParts));
      // 定时刷新已用时间/速率，避免单个分块耗时较长时界面看似卡住（B-2）
      ticker = setInterval(() => {
        if (isCanceled()) return;
        setChunkProgress(buildProgressText(doneParts, totalParts, extraText || undefined));
      }, 500);
      for (let i = 0; i < totalParts; i++) {
        if (uploaded.has(i)) continue;
        if (isCanceled()) {
          showToast(`已取消上传「${file.name}」`, "info");
          void api.cancelChunkedUpload(kbId, activeSessionId).catch(() => {});
          return false;
        }
        const chunk = file.slice(i * partSize, Math.min(file.size, (i + 1) * partSize));
        let lastError: unknown = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
          if (isCanceled()) break;
          try {
            extraText = `第 ${i + 1}/${totalParts} 片${attempt > 1 ? ` · 第 ${attempt}/3 次重试` : ""}`;
            setChunkProgress(buildProgressText(doneParts, totalParts, extraText));
            await api.uploadChunk(kbId, activeSessionId, i, chunk, signal);
            lastError = null;
            break;
          } catch (e) {
            if (isCanceled()) {
              lastError = e;
              break;
            }
            lastError = e;
            if (attempt < 3) {
              extraText = `第 ${i + 1}/${totalParts} 片 · 第 ${attempt}/3 次失败，正在自动重试...`;
              setChunkProgress(buildProgressText(doneParts, totalParts, extraText));
              await new Promise((r) => setTimeout(r, 600 * attempt));
            }
          }
        }
        if (isCanceled()) {
          showToast(`已取消上传「${file.name}」`, "info");
          void api.cancelChunkedUpload(kbId, activeSessionId).catch(() => {});
          return false;
        }
        if (lastError) throw lastError;
        doneParts += 1;
        uploaded.add(i);
        extraText = "";
        setChunkProgress(buildProgressText(doneParts, totalParts));
      }
      if (ticker) {
        clearInterval(ticker);
        ticker = null;
      }
      setChunkProgress("分段上传完成，正在合并并解析...");
      try {
        const doc = await api.completeChunkedUpload(kbId, activeSessionId);
        setDocs((prev) => [doc, ...prev]);
        showToast(`「${file.name}」分段上传成功，正在解析与分块`, "success");
        return true;
      } catch (err) {
        const raw = err instanceof Error ? err.message : "";
        if (/已存在同名文档|409/.test(raw)) {
          setOverwriteTarget({ label: file.name, kbId, uploadId: activeSessionId });
          return false;
        }
        throw err;
      }
    } catch (err) {
      if (isCanceled()) {
        showToast(`已取消上传「${file.name}」`, "info");
        return false;
      }
      showToast(`「${file.name}」分段上传失败：${err instanceof Error ? err.message : "未知错误"}`);
      return false;
    } finally {
      if (ticker) clearInterval(ticker);
      setChunkProgress("");
    }
  }

  /** 覆盖更新同名文档（版本 +1） */
  async function handleConfirmOverwrite() {
    if (!overwriteTarget) return;
    const target = overwriteTarget;
    setOverwriteTarget(null);
    try {
      const doc = target.uploadId
        ? await api.completeChunkedUpload(target.kbId, target.uploadId, true)
        : await api.uploadDoc(target.kbId, target.file as File, true);
      setDocs((prev) => {
        const rest = prev.filter((d) => d.id !== doc.id);
        return [doc, ...rest];
      });
      showToast(`「${target.label}」已覆盖更新为 v${doc.version ?? 2}，正在重建索引`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "覆盖更新失败");
    }
  }

  /** 原文档预览：文本类内嵌展示，PDF/Word 新窗口打开 */
  async function handlePreviewOriginal(doc: KbDocument) {
    if (!selectedKbId) return;
    try {
      const blob = await fetchDocumentBlob(selectedKbId, doc.id, false);
      const type = (doc.fileType || "").toLowerCase();
      if (["txt", "md", "csv", "json"].includes(type)) {
        const text = await blob.text();
        setOriginalPreview({ doc, text });
      } else {
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank");
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "原文档预览失败");
    }
  }

  /** 下载原文档 */
  async function handleDownloadOriginal(doc: KbDocument) {
    if (!selectedKbId) return;
    try {
      const blob = await fetchDocumentBlob(selectedKbId, doc.id, true);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(`已开始下载「${doc.fileName}」（保存至浏览器默认下载目录）`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "下载原文档失败");
    }
  }

  /** 批量移动选中文档到其他知识库 */
  async function handleBatchMove() {
    if (!selectedKbId || selectedDocIds.length === 0) return;
    if (!moveTargetKb) {
      setMoveError("请选择目标知识库后再移动");
      return;
    }
    setMoveError("");
    setBatchBusy(true);
    try {
      const res = await api.batchMoveDocuments(selectedKbId, selectedDocIds, moveTargetKb);
      setMoveOpen(false);
      setSelectedDocIds([]);
      await loadDocs(selectedKbId);
      // B11：同步刷新知识库列表中的文档数（源库减少、目标库增加）
      void loadKnowledgeBases();
      showToast(`已移动 ${res?.moved ?? 0} 份文档`, "success");
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "批量移动失败");
    } finally {
      setBatchBusy(false);
    }
  }

  /** 批量重建索引 */
  async function handleBatchReindex() {
    if (!selectedKbId || selectedDocIds.length === 0) return;
    setBatchBusy(true);
    try {
      const res = await api.batchReindexDocuments(selectedKbId, selectedDocIds);
      const submitted = new Set(selectedDocIds);
      // P1-5：立即回显排队状态，用户无需猜测是否生效
      setDocs((prev) =>
        prev.map((d) =>
          submitted.has(d.id)
            ? { ...d, status: "PENDING", errorMessage: undefined, chunkCount: 0, totalChunks: undefined }
            : d
        )
      );
      setSelectedDocIds([]);
      await loadDocs(selectedKbId);
      showToast(`已提交 ${res?.submitted ?? submitted.size} 份文档重建索引，可在状态列查看进度`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "批量重建失败");
    } finally {
      setBatchBusy(false);
    }
  }

  /** 导出当前筛选后的文档列表（CSV） */
  function handleExportDocs() {
    if (filteredDocs.length === 0) {
      showToast("暂无可导出的文档", "error");
      return;
    }
    const tzLabel = localTimezoneLabel();
    const header = `fileName,fileType,status,chunkCount,version,createdAt(本地时间 ${tzLabel})`;
    // P2-11：文件名是用户可控值（上传/重命名），必须走统一 csvLine 做公式注入防护（= + - @ 前置 '）+ 引号/换行转义
    const rows = filteredDocs.map((d) =>
      csvLine([
        d.fileName ?? "",
        d.fileType ?? "",
        d.status ?? "",
        d.chunkCount ?? 0,
        d.version ?? 1,
        formatExportTime(d.createdAt),
      ])
    );
    const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const filename = `nexusrag-documents-${selectedKbId ?? "all"}-${localDateStamp()}.csv`;
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast(`已导出 ${filteredDocs.length} 条文档记录（${filename}，时间列已标注为 ${tzLabel}）`, "success");
  }

  /** 批量上传队列：支持中途取消，取消后立即中断当前请求并停止后续文件（B-2） */
  async function processFiles(files: File[]) {
    if (files.length === 0) return;
    uploadAbortRef.current = false;
    const controller = new AbortController();
    uploadControllerRef.current = controller;
    setUploadingCount(files.length);
    let ok = 0;
    let canceled = false;
    try {
      for (const file of files) {
        if (uploadAbortRef.current) {
          canceled = true;
          break;
        }
        const success = await uploadOneFile(file, controller.signal);
        if (uploadAbortRef.current) {
          canceled = true;
          if (success) ok++;
          break;
        }
        if (success) ok++;
        setUploadingCount((prev) => Math.max(0, prev - 1));
      }
    } finally {
      setUploadingCount(0);
      uploadControllerRef.current = null;
    }
    if (canceled) {
      showToast(`已取消上传（已完成 ${ok}/${files.length} 个文件）`, "info");
      return;
    }
    if (files.length === 1 && ok === 1) {
      showToast(`「${files[0].name}」上传成功，正在解析与分块`, "success");
    } else if (files.length > 1) {
      showToast(`批量上传完成：成功 ${ok}/${files.length} 个文件`, ok === files.length ? "success" : "error");
    }
  }

  function cancelUploads() {
    uploadAbortRef.current = true;
    uploadControllerRef.current?.abort();
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (isViewer) {
      showToast("只读成员模式无法上传文档", "error");
      return;
    }
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    await processFiles(files);
  }

  async function handleDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    if (isViewer) {
      showToast("只读成员模式无法上传文档", "error");
      return;
    }
    setDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    await processFiles(files);
  }

  function openDeleteKbConfirm(kb: { id: number; name: string }) {
    setDeleteKbTarget(kb);
    setKbImpact(null);
    setKbImpactFailed(false);
    setKbImpactLoading(true);
    api
      .getKbDeletionImpact(kb.id)
      .then((impact) => {
        setKbImpact(impact);
        setKbImpactLoading(false);
      })
      .catch(() => {
        setKbImpactFailed(true);
        setKbImpactLoading(false);
      });
  }

  async function handleConfirmDeleteKb() {
    if (!deleteKbTarget || deleteKbBusy) return;
    const { id, name } = deleteKbTarget;
    setDeleteKbBusy(true);
    const controller = new AbortController();
    try {
      // 删除超时 60 秒（默认）：后端需要解绑会话与清理本库评估，15s 容易误超时
      const res = await api.deleteKnowledgeBase(id, { signal: controller.signal, timeoutMs: 60_000 });
      const remaining = knowledgeBases.filter((k) => k.id !== id);
      setKnowledgeBases(remaining);
      // 同步 store 中绑定到该库的会话（后端解绑保留会话），避免侧边栏仍显示已删除知识库
      const state = useWorkspaceStore.getState();
      state.conversations
        .filter((c) => c.kbId === id)
        .forEach((c) => patchConversationKb(c.id, null));
      if (selectedKbId === id) {
        setSelectedKbId(remaining.length > 0 ? remaining[0].id : null);
        setDocs([]);
      }
      setDeleteKbTarget(null);
      const unbound = res && typeof res.unboundConversations === "number" ? res.unboundConversations : null;
      const deletedEvals = res && typeof res.deletedEvaluations === "number" ? res.deletedEvaluations : null;
      const extra =
        unbound !== null || deletedEvals !== null
          ? `（已解绑 ${unbound ?? kbImpact?.conversations ?? 0} 个会话，清理 ${deletedEvals ?? kbImpact?.evaluations ?? 0} 条本库评估）`
          : "";
      showToast(`知识库「${name}」已删除${extra}`, "success");
    } catch (err) {
      // 删除失败保留确认弹窗，便于用户看到原因后重试
      showToast(err instanceof Error ? err.message : "删除知识库失败，请稍后重试", "error");
    } finally {
      setDeleteKbBusy(false);
    }
  }

  async function handleConfirmDeleteDoc() {
    if (!deleteDocTarget || !selectedKbId) return;
    const { id, name } = deleteDocTarget;
    setDeleteDocTarget(null);
    // L-3：乐观移除，删除后立即从列表消失
    const snapshot = docs;
    setDocs((prev) => prev.filter((d) => d.id !== id));
    if (previewDoc?.id === id) {
      setPreviewDoc(null);
    }
    try {
      await api.deleteDocument(selectedKbId, id);
      showToast(`文档「${name}」已删除`, "success");
    } catch (err) {
      setDocs(snapshot);
      showToast(err instanceof Error ? err.message : "删除文档失败");
    }
  }

  async function handlePreviewDoc(doc: KbDocument) {
    if (doc.status !== "READY" || !selectedKbId) return;
    setPreviewDoc(doc);
    setPreviewChunks([]);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const list = await api.getDocumentChunks(selectedKbId, doc.id);
      setPreviewChunks(Array.isArray(list) ? list : []);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "加载分块失败");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleSaveKbRename(kbId: number) {
    const trimmed = editingKbName.trim();
    if (!trimmed) {
      setKbRenameError(isEn ? "Knowledge base name cannot be empty" : "知识库名称不能为空");
      return;
    }
    if (trimmed.length > 128) {
      setKbRenameError(isEn ? "Name (max 128 characters)" : "名称最长 128 字");
      return;
    }
    setKbRenameError("");
    try {
      const updated = await api.updateKb(kbId, { name: trimmed });
      setKnowledgeBases(knowledgeBases.map((k) => (k.id === kbId ? { ...k, name: updated.name || trimmed } : k)));
      setEditingKbId(null);
      showToast("知识库已重命名", "success");
    } catch (err) {
      // B12：重命名失败（如同名 409）时保留编辑态与输入内容，并在行内展示原因
      const message = err instanceof Error ? err.message : "重命名知识库失败";
      setKbRenameError(message);
      showToast(message, "error");
    }
  }

  async function handleSaveDocRename(docId: number) {
    const targetDoc = docs.find((d) => d.id === docId);
    const oldName = targetDoc?.fileName ?? "";
    const lockedExt = oldName.includes(".") ? oldName.slice(oldName.lastIndexOf(".") + 1).toLowerCase() : "";
    const rawInput = editingDocName.trim();
    // 扩展名锁定：输入框只编辑主文件名，后缀由系统自动拼接，避免误改格式导致 400
    const baseName =
      lockedExt && rawInput.toLowerCase().endsWith(`.${lockedExt}`)
        ? rawInput.slice(0, rawInput.length - lockedExt.length - 1)
        : rawInput;
    const trimmed = lockedExt ? `${baseName}.${lockedExt}` : baseName;
    if (!baseName) {
      setDocRenameError("文档名称不能为空");
      showToast("文档名称不能为空", "error");
      return;
    }
    if (/[\\/]|\.\./.test(trimmed)) {
      setDocRenameError("文档名称不能包含路径字符（/、\\、..）");
      showToast("文档名称不能包含路径字符（/、\\、..）", "error");
      return;
    }
    if (trimmed.includes("<") || trimmed.includes(">")) {
      setDocRenameError("文档名称不能包含 < 或 > 尖括号");
      showToast("文档名称不能包含 < 或 > 尖括号", "error");
      return;
    }
    if (!selectedKbId) return;
    setDocRenameError("");
    try {
      await api.renameDocument(selectedKbId, docId, trimmed);
      setDocs(docs.map((d) => (d.id === docId ? { ...d, fileName: trimmed } : d)));
      setEditingDocId(null);
      showToast("文档已重命名", "success");
    } catch (err) {
      const message = err instanceof Error ? err.message : "重命名文档失败";
      setDocRenameError(message);
      showToast(message, "error");
    }
  }

  /** P3-19：创建后仍可调整分块参数（仅影响后续上传与重建索引） */
  async function handleSaveChunkConfig() {
    if (!chunkEditKb) return;
    // P1-10：越界参数明确报错，避免服务端静默钳制后用户误以为保存成功
    if (!Number.isFinite(chunkEditSize) || chunkEditSize < 200 || chunkEditSize > 2000) {
      showToast("分块大小需在 200–2000 字符之间", "error");
      return;
    }
    if (
      !Number.isFinite(chunkEditOverlap) ||
      chunkEditOverlap < 0 ||
      chunkEditOverlap > Math.floor(chunkEditSize / 2)
    ) {
      showToast(`分块重叠需在 0–${Math.floor(chunkEditSize / 2)} 之间`, "error");
      return;
    }
    setChunkSaving(true);
    try {
      const updated = await api.updateKb(chunkEditKb.id, {
        chunkSize: chunkEditSize,
        chunkOverlap: chunkEditOverlap,
      });
      setKnowledgeBases(
        knowledgeBases.map((k) =>
          k.id === chunkEditKb.id
            ? { ...k, chunkSize: updated.chunkSize ?? chunkEditSize, chunkOverlap: updated.chunkOverlap ?? chunkEditOverlap }
            : k
        )
      );
      setChunkEditKb(null);
      showToast("分块参数已保存，对后续上传与重建索引生效", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存分块参数失败");
    } finally {
      setChunkSaving(false);
    }
  }

  /** M-6：失败重试 / 重建索引 */
  async function handleReindex(doc: KbDocument) {
    if (!selectedKbId) return;
    try {
      await api.reindexDocument(selectedKbId, doc.id);
      // B12：重建索引回显排队状态时清空旧的分块进度，避免「排队中」与旧的「已向量化 N 个分块」并存
      setDocs(
        docs.map((d) =>
          d.id === doc.id
            ? { ...d, status: "PENDING", errorMessage: undefined, chunkCount: 0, totalChunks: undefined }
            : d
        )
      );
      showToast(
        doc.status === "FAILED" ? `「${doc.fileName}」已重新提交处理` : `「${doc.fileName}」已开始重建索引`,
        "success"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重建索引失败");
    }
  }

  /** 长任务取消（严重 #9 配套）：取消后端向量化任务 */
  async function handleCancelDoc(doc: KbDocument) {
    if (!selectedKbId) return;
    try {
      await api.cancelDocument(selectedKbId, doc.id);
      setDocs(
        docs.map((d) =>
          d.id === doc.id ? { ...d, status: "FAILED", errorMessage: "处理已取消（用户手动取消）" } : d
        )
      );
      showToast(`已取消「${doc.fileName}」的处理`, "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "取消失败");
    }
  }

  const isProcessingStatus = (status: KbDocument["status"]) =>
    status === "PENDING" ||
    status === "PROCESSING" ||
    (status as string) === "PARSING" ||
    (status as string) === "CHUNKING" ||
    (status as string) === "EMBEDDING";

  const filteredDocs = docs.filter((doc) => {
    const statusMatch =
      docFilter === "ALL" ||
      (docFilter === "PROCESSING" && isProcessingStatus(doc.status)) ||
      (docFilter === "READY" && doc.status === "READY") ||
      (docFilter === "FAILED" && doc.status === "FAILED");
    const keywordMatch = !docKeyword.trim() || doc.fileName.toLowerCase().includes(docKeyword.trim().toLowerCase());
    return statusMatch && keywordMatch;
  });
  const selectedDocs = docs.filter((d) => selectedDocIds.includes(d.id));

  function toggleDocSelection(id: number) {
    setSelectedDocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    const visibleIds = filteredDocs.map((d) => d.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedDocIds.includes(id));
    setSelectedDocIds(allSelected
      ? selectedDocIds.filter((id) => !visibleIds.includes(id))
      : Array.from(new Set([...selectedDocIds, ...visibleIds])));
  }

  async function handleBatchDelete() {
    if (!selectedKbId || selectedDocIds.length === 0) return;
    setBatchDeleting(true);
    try {
      const res = await api.batchDeleteDocuments(selectedKbId, selectedDocIds);
      setDocs((prev) => prev.filter((d) => !selectedDocIds.includes(d.id)));
      setSelectedDocIds([]);
      setBatchDeleteOpen(false);
      showToast(`已删除 ${res?.deleted ?? selectedDocIds.length} 份文档`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "批量删除失败");
    } finally {
      setBatchDeleting(false);
    }
  }

  /** 处理进度与预计剩余（基于已用时间与已完成分片数估算） */
  function docProgress(doc: KbDocument) {
    const total = doc.totalChunks ?? 0;
    const done = doc.chunkCount ?? 0;
    if (total <= 0) return null;
    const pct = Math.min(100, Math.round((done / total) * 100));
    let etaText = "";
    if (done > 0 && done < total && doc.createdAt) {
      const started = new Date(`${doc.createdAt.replace(" ", "T")}Z`).getTime();
      const elapsedSec = Math.max(1, (Date.now() - started) / 1000);
      const speed = done / elapsedSec;
      if (speed > 0) {
        const remaining = Math.ceil((total - done) / speed);
        if (remaining > 0 && remaining < 3600) etaText = ` · 预计剩余约 ${remaining}s`;
      }
    }
    return { pct, done, total, etaText };
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const selectedKb = knowledgeBases.find((k) => k.id === selectedKbId);
  const selectedKbName = selectedKb?.name ?? "";
  const docsInSync = !!selectedKbId && docsLoaded && docsKbId === selectedKbId;
  const selectedKbDocCount = docsInSync ? docs.length : selectedKb?.documentCount ?? 0;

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
            <h1 className="text-sm font-semibold">知识库管理</h1>
            <p className={`text-[11px] ${subtleText}`}>
              创建知识库并上传多格式文档，自动分块并构建向量索引
            </p>
          </div>
        </div>
        <button
          ref={newKbTriggerRef}
          type="button"
          onClick={() => {
            if (isViewer) {
              showToast("只读成员模式无法创建知识库", "error");
              return;
            }
            setShowNewKb((v) => !v);
            setCreateKbError("");
            if (!showNewKb) {
              // B9：打开新建表单时恢复默认分块参数（500/80）
              setNewKbChunkSize(500);
              setNewKbChunkOverlap(80);
              setShowAdvanced(false);
            }
          }}
          disabled={isViewer}
          title={isViewer ? "只读成员模式无法创建知识库" : "新建知识库"}
          className="px-3 sm:px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span className="whitespace-nowrap">新建知识库</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl w-full mx-auto space-y-6">
        {/* KPI Summary Bar（P1-5：全局指标与当前 KB 指标明确区分口径） */}
        <div className="grid grid-cols-3 gap-3">
          <div className={`p-4 rounded-2xl border ${cardBg}`}>
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
              知识库总数（全部）
            </div>
            <div className="text-xl font-semibold tabular-nums mt-1">
              {knowledgeBases.length}
            </div>
          </div>
          <div className={`p-4 rounded-2xl border ${cardBg}`}>
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText} flex items-baseline gap-1 flex-wrap`}>
              <span>当前 KB 文档数</span>
              {selectedKbName ? <span className="normal-case opacity-80">· {selectedKbName}</span> : null}
            </div>
            <div className={`text-xl font-semibold tabular-nums mt-1 ${knowledgeBasesLoading && !knowledgeBasesLoaded ? "opacity-40" : ""}`}>
              {knowledgeBasesLoading && !knowledgeBasesLoaded ? "…" : selectedKbDocCount}
            </div>
          </div>
          <div className={`p-4 rounded-2xl border ${cardBg}`}>
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
              当前 KB 已就绪 (READY)
            </div>
            <div className={`text-xl font-semibold tabular-nums text-[#059669] mt-1 ${docsLoading && docs.length === 0 ? "opacity-40" : ""}`}>
              {knowledgeBasesLoading && !knowledgeBasesLoaded
                ? "…"
                : !selectedKbId
                ? 0
                : docsInSync
                ? docs.filter((d) => d.status === "READY").length
                : "…"}
            </div>
          </div>
        </div>

        {showNewKb && (
          <form
            ref={newKbFormRef}
            role="dialog"
            aria-modal="true"
            aria-label="新建知识库"
            onSubmit={handleCreateKb}
            noValidate
            className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <input
                  id="kb-name"
                  name="kbName"
                  autoFocus
                  maxLength={128}
                  aria-label={isEn ? "Knowledge base name" : "知识库名称"}
                  aria-describedby="kb-name-limit-hint"
                  value={newKbName}
                  aria-invalid={!!createKbError && !newKbName.trim()}
                  onChange={(e) => {
                    setNewKbName(e.target.value);
                    if (createKbError) setCreateKbError("");
                  }}
                  placeholder={isEn ? "Name (max 128 characters)" : "知识库名称（必填）"}
                  className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none focus:border-[#2563EB] ${
                    createKbError && !newKbName.trim()
                      ? "border-[#DC2626]"
                      : "border-slate-300 dark:border-slate-700"
                  }`}
                />
                <div
                  id="kb-name-limit-hint"
                  data-no-i18n
                  className={`flex items-center justify-between text-[10px] ${subtleText}`}
                >
                  <span>{isEn ? "Name (max 128 characters)" : "名称最长 128 字"}</span>
                  <span className="tabular-nums">{newKbName.length}/128</span>
                </div>
              </div>
              <input
                id="kb-desc"
                name="kbDesc"
                aria-label="知识库描述（可选）"
                value={newKbDesc}
                onChange={(e) => setNewKbDesc(e.target.value)}
                placeholder="描述（可选）"
                className="px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            {createKbError && (
              <p role="alert" className="text-[11px] text-[#DC2626]">
                {createKbError}
              </p>
            )}
            {/* M-4：知识库高级配置（分块参数） */}
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`text-xs ${subtleText} hover:text-[#2563EB] transition-colors`}
            >
              {showAdvanced ? "收起高级配置 ▲" : "高级配置（分块参数）▼"}
            </button>
            {showAdvanced && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-inherit">
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>分块大小（字符，200–2000）</span>
                  <input
                    type="number"
                    min={200}
                    max={2000}
                    value={newKbChunkSize}
                    onChange={(e) => setNewKbChunkSize(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] tabular-nums"
                  />
                </label>
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>{`分块重叠（字符，0–${Math.floor(newKbChunkSize / 2)}）`}</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.floor(newKbChunkSize / 2)}
                    value={newKbChunkOverlap}
                    onChange={(e) => setNewKbChunkOverlap(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] tabular-nums"
                  />
                </label>
                <p className={`text-[11px] sm:col-span-2 ${subtleText}`}>
                  分块越大上下文越完整但检索粒度变粗；重叠可减少语义切断。上传文档后按此配置分块。
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewKb(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={creatingKb}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {creatingKb ? "创建中..." : "创建"}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* KB Cards */}
          <div className="space-y-2.5">
            <h2 className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
              {`知识库列表 (${knowledgeBases.length})`}
            </h2>
            {knowledgeBasesLoading && !knowledgeBasesLoaded ? (
              <div className="space-y-2" aria-busy="true" aria-label="加载知识库列表">
                {[0, 1, 2].map((i) => (
                  <div key={i} className={`h-16 rounded-xl border animate-pulse ${cardBg}`} />
                ))}
              </div>
            ) : knowledgeBasesError ? (
              <div role="alert" className="p-4 rounded-xl border border-[#DC2626]/40 bg-[#DC2626]/10 text-xs space-y-2">
                <div className="font-semibold text-[#DC2626]">知识库列表加载失败</div>
                <p className={subtleText}>
                  无法获取知识库列表，请重试后再操作（当前并无可确认的空列表结论）。原因：{knowledgeBasesError}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void loadKnowledgeBases();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium"
                >
                  重试
                </button>
              </div>
            ) : knowledgeBases.length === 0 ? (
              <div className={`p-4 rounded-xl border text-xs ${cardBg} ${subtleText}`}>
                暂无知识库，点击右上角「新建知识库」创建。
              </div>
            ) : (
              <div className="space-y-2">
                {knowledgeBases.map((kb) => {
                  const active = selectedKbId === kb.id;
                  const isEditing = editingKbId === kb.id;
                  return (
                    <div
                      key={kb.id}
                      className={`group w-full text-left px-3.5 py-3 rounded-xl border text-sm flex items-start justify-between gap-2.5 transition-all ${
                        active
                          ? "bg-[#2563EB]/10 border-[#2563EB] text-[#2563EB] font-medium shadow-sm"
                          : `${cardBg} hover:border-slate-400 dark:hover:border-slate-600`
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        {isEditing ? (
                          <div className="flex items-start gap-2.5 min-w-0">
                            <BookOpen className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="min-w-0 flex-1 space-y-1">
                              <input
                                autoFocus
                                maxLength={128}
                                value={editingKbName}
                                aria-label={isEn ? `Knowledge base name (rename ${kb.name})` : `知识库名称（重命名 ${kb.name}）`}
                                onChange={(e) => {
                                  setEditingKbName(e.target.value);
                                  if (kbRenameError) setKbRenameError("");
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleSaveKbRename(kb.id);
                                  if (e.key === "Escape") {
                                    setEditingKbId(null);
                                    setKbRenameError("");
                                  }
                                }}
                                placeholder={isEn ? "Name (max 128 characters)" : "知识库名称"}
                                className={`w-full bg-transparent outline-none text-sm border-b ${
                                  kbRenameError ? "border-[#DC2626]" : "border-[#2563EB]"
                                }`}
                              />
                              <div data-no-i18n className={`flex items-center justify-between text-[10px] ${subtleText}`}>
                                <span>{isEn ? "Name (max 128 characters)" : "名称最长 128 字"}</span>
                                <span className="tabular-nums">{editingKbName.length}/128</span>
                              </div>
                              {kbRenameError && (
                                <p role="alert" className="text-[10px] text-[#DC2626]">
                                  {kbRenameError}
                                </p>
                              )}
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleSaveKbRename(kb.id)}
                                  className="px-2 py-0.5 rounded-md text-[10px] bg-[#059669] text-white inline-flex items-center gap-0.5"
                                >
                                  <Check className="w-3 h-3" />
                                  保存
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingKbId(null);
                                    setKbRenameError("");
                                  }}
                                  className="px-2 py-0.5 rounded-md text-[10px] border border-slate-300 dark:border-slate-700 inline-flex items-center gap-0.5"
                                >
                                  <X className="w-3 h-3" />
                                  取消
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedKbId(kb.id)}
                            aria-pressed={active}
                            aria-label={`选择知识库 ${kb.name}`}
                            className="w-full text-left flex items-start gap-2.5 min-w-0 cursor-pointer"
                          >
                            <BookOpen className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <span className="min-w-0 block">
                              <span className="block truncate">{kb.name}</span>
                              <span data-no-i18n className={`block text-xs mt-0.5 ${subtleText}`}>
                                {isEn
                                  ? `${kb.documentCount != null ? `${kb.documentCount} ${kb.documentCount === 1 ? "document" : "documents"} · ` : ""}${kb.chunkSize ? `chunks ${kb.chunkSize}/${kb.chunkOverlap}` : ""}`
                                  : `${kb.documentCount != null ? `${kb.documentCount} 个文档 · ` : ""}${kb.chunkSize ? `分块 ${kb.chunkSize}/${kb.chunkOverlap}` : ""}`}
                              </span>
                              {kb.description && (
                                <span className={`block text-xs truncate mt-0.5 ${subtleText}`}>
                                  {kb.description}
                                </span>
                              )}
                            </span>
                          </button>
                        )}
                      </div>
                      <div className="flex flex-col gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isViewer) return;
                            setEditingKbId(kb.id);
                            setEditingKbName(kb.name);
                            setKbRenameError("");
                          }}
                          disabled={isViewer}
                          className="p-1 rounded-lg hover:bg-slate-500/15 text-slate-400 hover:text-[#2563EB] transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                          aria-label={`重命名知识库 ${kb.name}`}
                          title={isViewer ? "只读成员模式无法重命名知识库" : "重命名知识库"}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isViewer) return;
                            setChunkEditKb(kb);
                            setChunkEditSize(kb.chunkSize ?? 500);
                            setChunkEditOverlap(kb.chunkOverlap ?? 80);
                          }}
                          disabled={isViewer}
                          className="p-1 rounded-lg hover:bg-slate-500/15 text-slate-400 hover:text-[#2563EB] transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                          aria-label={`调整分块参数 ${kb.name}`}
                          title={isViewer ? "只读成员模式无法调整分块参数" : "分块参数"}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isViewer) return;
                            openDeleteKbConfirm(kb);
                          }}
                          disabled={isViewer}
                          className="p-1 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                          aria-label={`删除知识库 ${kb.name}`}
                          title={isViewer ? "只读成员模式无法删除知识库" : "删除知识库"}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upload Zone + Document List */}
          <div className="md:col-span-2 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 data-no-i18n className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
                  {isEn
                    ? selectedKb
                      ? docFilter !== "ALL" || docKeyword.trim()
                        ? `Documents in "${selectedKb.name}" (${filteredDocs.length} of ${docs.length})`
                        : `Documents in "${selectedKb.name}" (${selectedKbDocCount})`
                      : `Documents (${selectedKbDocCount})`
                    : `${selectedKb ? `「${selectedKb.name}」文档列表` : "文档列表"}${
                        docs.length > 0 || docsInSync
                          ? docFilter !== "ALL" || docKeyword.trim()
                            ? `（筛选 ${filteredDocs.length}/${docs.length}）`
                            : `（${docsInSync ? docs.length : selectedKbDocCount}）`
                          : ""
                      }`}
                </h2>
                {uploadingCount > 0 && (
                  <span className="text-xs text-[#2563EB] inline-flex items-center gap-2">
                    正在上传 {uploadingCount} 个文件...
                    <button
                      type="button"
                      onClick={cancelUploads}
                      className="px-1.5 py-0.5 rounded border border-[#2563EB]/40 text-[10px] hover:bg-[#2563EB]/10"
                    >
                      取消
                    </button>
                  </span>
                )}
                {chunkProgress && (
                  <span className="text-xs text-[#D97706] inline-flex items-center gap-2">
                    {chunkProgress}
                    <button
                      type="button"
                      onClick={cancelUploads}
                      className="px-1.5 py-0.5 rounded border border-[#D97706]/40 text-[10px] hover:bg-[#D97706]/10"
                    >
                      取消上传
                    </button>
                  </span>
                )}
              </div>
              {selectedKbId && docs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: "ALL", label: "全部" },
                      { key: "PROCESSING", label: "处理中" },
                      { key: "READY", label: "已就绪" },
                      { key: "FAILED", label: "失败" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setDocFilter(f.key)}
                      className={`px-2 py-1 rounded-lg text-[11px] border transition-colors ${
                        docFilter === f.key
                          ? "bg-[#2563EB] text-white border-[#2563EB]"
                          : `border-slate-300 dark:border-slate-700 ${subtleText} hover:border-[#2563EB]`
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <input
                    value={docKeyword}
                    onChange={(e) => setDocKeyword(e.target.value)}
                    placeholder="搜索文档名"
                    className="w-32 px-2 py-1 rounded-lg text-[11px] bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  />
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className={`px-2 py-1 rounded-lg text-[11px] border border-slate-300 dark:border-slate-700 ${subtleText} hover:border-[#2563EB] transition-colors`}
                  >
                    全选当前
                  </button>
                  <button
                    type="button"
                    onClick={handleExportDocs}
                    className={`px-2 py-1 rounded-lg text-[11px] border border-slate-300 dark:border-slate-700 ${subtleText} hover:border-[#2563EB] transition-colors`}
                  >
                    导出 CSV
                  </button>
                  {selectedDocIds.length > 0 && (
                    <>
                      <span className="text-[11px] text-[#2563EB] tabular-nums">
                        已选 {selectedDocIds.length} 项
                      </span>
                      <button
                        type="button"
                        onClick={() => setBatchDeleteOpen(true)}
                        className="px-2 py-1 rounded-lg text-[11px] bg-[#DC2626] hover:bg-red-500 text-white inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                        批量删除
                      </button>
                      {knowledgeBases.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            // B11：不预选目标知识库，避免用户未注意时把文档误移动到第一个库
                            setMoveTargetKb(null);
                            setMoveError("");
                            setMoveOpen(true);
                          }}
                          disabled={batchBusy}
                          className="px-2 py-1 rounded-lg text-[11px] border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          批量移动
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleBatchReindex}
                        disabled={batchBusy}
                        className="px-2 py-1 rounded-lg text-[11px] border border-slate-300 dark:border-slate-700 hover:border-[#D97706] inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw className="w-3 h-3" />
                        批量重建
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedDocIds([])}
                        className={`px-2 py-1 rounded-lg text-[11px] ${subtleText} hover:text-[#2563EB] transition-colors`}
                      >
                        取消选择
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {selectedKbId && (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={(e) => {
                  if (isViewer) e.preventDefault();
                }}
                className={`flex flex-col items-center justify-center gap-1.5 p-5 rounded-2xl border-2 border-dashed transition-colors text-center ${
                  isViewer
                    ? `${cardBg} border-slate-300 dark:border-slate-700 opacity-70 cursor-not-allowed`
                    : dragging
                    ? "border-[#2563EB] bg-[#2563EB]/10 cursor-pointer"
                    : `${cardBg} border-slate-300 dark:border-slate-700 hover:border-[#2563EB]/60 cursor-pointer`
                }`}
              >
                <Upload className="w-5 h-5 text-[#2563EB]" />
                <span className="text-xs font-medium">
                  {isViewer ? "只读成员模式：无法上传文档" : "拖拽文件到此处，或点击选择上传（支持多选）"}
                </span>
                <span className={`text-[11px] ${subtleText}`}>
                  支持 .pdf / .docx / .md / .txt / .csv / .json · 单文件 ≤ 10MB（更大文件自动分段续传，≤ 100MB）
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.md,.csv,.json"
                  multiple
                  disabled={isViewer}
                  onChange={handleUpload}
                  className="hidden"
                />
              </label>
            )}

            {!selectedKbId ? (
              <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
                请先在左侧选择或创建一个知识库
              </div>
            ) : (
              <AsyncListState
                loading={docsLoading}
                error={docsError}
                hasData={docs.length > 0}
                isEmpty={docs.length === 0}
                onRetry={() => selectedKbId && loadDocs(selectedKbId)}
                loadingNode={
                  <div className="space-y-2" aria-busy="true" aria-label="加载文档列表">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className={`h-16 rounded-xl border animate-pulse ${cardBg}`} />
                    ))}
                  </div>
                }
                emptyNode={
                  <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
                    暂无文档，上传后将自动分块并构建向量索引
                  </div>
                }
              >
              {filteredDocs.length === 0 ? (
                <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
                  {docKeyword.trim()
                    ? `没有匹配「${docKeyword.trim()}」的文档`
                    : `「${docFilter === "PROCESSING" ? "处理中" : docFilter === "READY" ? "已就绪" : "失败"}」状态下暂无文档`}
                </div>
              ) : (
              <div className="space-y-2">
                {filteredDocs.map((doc) => {
                  const isEditingDoc = editingDocId === doc.id;
                  const progress = docProgress(doc);
                  return (
                    <div
                      key={doc.id}
                      onClick={() => handlePreviewDoc(doc)}
                      className={`px-4 py-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 ${cardBg} ${
                        doc.status === "READY"
                          ? "cursor-pointer hover:border-[#2563EB]/60 transition-colors"
                          : ""
                      }`}
                    >
                      <div className="flex items-start sm:items-center gap-2.5 min-w-0 w-full sm:w-auto flex-1">
                        {!isViewer && (
                          <input
                            type="checkbox"
                            checked={selectedDocIds.includes(doc.id)}
                            onChange={() => toggleDocSelection(doc.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="w-3.5 h-3.5 shrink-0 accent-[#2563EB]"
                            aria-label={`选择文档 ${doc.fileName}`}
                          />
                        )}
                        <FileText className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${subtleText}`} />
                        <div className="min-w-0 flex-1">
                          {isEditingDoc ? (
                            <div className="space-y-1">
                              <div className="flex items-center">
                                <input
                                  autoFocus
                                  value={editingDocName}
                                  onChange={(e) => {
                                    setEditingDocName(e.target.value);
                                    if (docRenameError) setDocRenameError("");
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") handleSaveDocRename(doc.id);
                                    if (e.key === "Escape") {
                                      setEditingDocId(null);
                                      setDocRenameError("");
                                    }
                                  }}
                                  placeholder="文档名称"
                                  aria-label="文档名称（扩展名不可修改）"
                                  className={`flex-1 min-w-0 bg-transparent outline-none text-xs border-b ${
                                    docRenameError ? "border-[#DC2626]" : "border-[#2563EB]"
                                  }`}
                                />
                                {doc.fileName.includes(".") && (
                                  <span className={`text-xs font-mono px-1 border-b border-slate-400/60 ${subtleText}`}>
                                    {doc.fileName.slice(doc.fileName.lastIndexOf("."))}
                                  </span>
                                )}
                              </div>
                              <p className={`text-[10px] ${subtleText}`}>
                                文件扩展名已锁定，不可修改格式
                              </p>
                              {docRenameError && (
                                <p role="alert" className="text-[10px] text-[#DC2626]">
                                  {docRenameError}
                                </p>
                              )}
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSaveDocRename(doc.id);
                                  }}
                                  className="px-1.5 py-0.5 rounded text-[10px] bg-[#059669] text-white"
                                >
                                  保存
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingDocId(null);
                                    setDocRenameError("");
                                  }}
                                  className="px-1.5 py-0.5 rounded text-[10px] border border-slate-300 dark:border-slate-700"
                                >
                                  取消
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="font-medium break-all line-clamp-2" title={doc.fileName}>{doc.fileName}</div>
                          )}
                          <div className={`text-[11px] tabular-nums break-words ${subtleText}`}>
                            {doc.fileType} ·{" "}
                            {isEn
                              ? doc.status === "PENDING"
                                ? "Waiting to parse"
                                : isProcessingStatus(doc.status) && (doc.chunkCount ?? 0) > 0
                                ? `${doc.chunkCount} ${doc.chunkCount === 1 ? "chunk" : "chunks"} vectorized`
                                : `${doc.chunkCount ?? 0} ${(doc.chunkCount ?? 0) === 1 ? "chunk" : "chunks"}`
                              : doc.status === "PENDING"
                              ? "等待解析"
                              : isProcessingStatus(doc.status) && (doc.chunkCount ?? 0) > 0
                              ? `已向量化 ${doc.chunkCount} 个分块`
                              : `${doc.chunkCount ?? 0} 个分块`}
                            {` · v${doc.version ?? 1}`}
                            {(doc.status as string) === "EMBEDDING" && (
                              <span className="ml-1 opacity-90">· 向量化中，大文件可能需要数分钟</span>
                            )}
                            {doc.errorMessage ? ` · ${doc.errorMessage}` : ""}
                          </div>
                          {progress && isProcessingStatus(doc.status) && (
                            <div className="mt-1.5 space-y-1 max-w-xs">
                              <div className="h-1 rounded-full bg-slate-500/20 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#2563EB] transition-all duration-500"
                                  style={{ width: `${Math.max(2, progress.pct)}%` }}
                                />
                              </div>
                              <div className={`text-[10px] tabular-nums ${subtleText}`}>
                                {`${progress.done}/${progress.total} 个分块（${progress.pct}%）${progress.etaText}`}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold tracking-wide ${
                            doc.status === "READY"
                              ? "bg-[#059669]/15 text-[#059669]"
                              : doc.status === "FAILED"
                              ? "bg-[#DC2626]/15 text-[#DC2626]"
                              : "bg-[#D97706]/15 text-[#D97706] animate-pulse"
                          }`}
                        >
                          {doc.status === "READY"
                            ? "已就绪"
                            : doc.status === "FAILED"
                            ? "失败"
                            : doc.status === "PENDING"
                            ? "排队中"
                            : (doc.status as string) === "PARSING"
                            ? "解析中"
                            : (doc.status as string) === "CHUNKING"
                            ? "分块中"
                            : (doc.status as string) === "EMBEDDING"
                            ? "向量化中"
                            : "处理中"}
                        </span>
                        <div className="flex flex-wrap items-center gap-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePreviewOriginal(doc);
                            }}
                            className="p-1.5 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors"
                            aria-label={`预览原文档 ${doc.fileName}`}
                            title="原文档预览"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownloadOriginal(doc);
                            }}
                            className="p-1.5 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors"
                            aria-label={`下载原文档 ${doc.fileName}`}
                            title="下载原文档"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {doc.status === "READY" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePreviewDoc(doc);
                              }}
                              className="p-1.5 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors"
                              aria-label={`预览分块 ${doc.fileName}`}
                              title="分块预览"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {/* 长任务取消（严重 #9 配套） */}
                          {!isViewer && isProcessingStatus(doc.status) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCancelDoc(doc);
                              }}
                              className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors"
                              aria-label={`取消处理 ${doc.fileName}`}
                              title="取消处理"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {/* M-6：失败重试 / 重建索引 */}
                          {!isViewer && (doc.status === "FAILED" || doc.status === "READY") && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleReindex(doc);
                              }}
                              className="p-1.5 rounded-lg hover:bg-[#D97706]/15 text-slate-400 hover:text-[#D97706] transition-colors"
                              aria-label={doc.status === "FAILED" ? `重试处理 ${doc.fileName}` : `重建索引 ${doc.fileName}`}
                              title={doc.status === "FAILED" ? "重试处理" : "重建索引"}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {!isViewer && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingDocId(doc.id);
                                  setEditingDocName(
                                    doc.fileName.includes(".")
                                      ? doc.fileName.slice(0, doc.fileName.lastIndexOf("."))
                                      : doc.fileName
                                  );
                                  setDocRenameError("");
                                }}
                                className="p-1.5 rounded-lg hover:bg-slate-500/15 text-slate-400 hover:text-[#2563EB] transition-colors"
                                aria-label={`重命名文档 ${doc.fileName}`}
                                title="重命名文档"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteDocTarget({ id: doc.id, name: doc.fileName });
                                }}
                                className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors"
                                aria-label={`删除文档 ${doc.fileName}`}
                                title="删除文档"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
              </AsyncListState>
            )}
          </div>
        </div>
      </div>

      {/* Slide-over chunk preview drawer */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex justify-end"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className={`w-full max-w-xl h-full border-l flex flex-col shadow-2xl ${cardBg}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-5 border-b border-inherit flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">{previewDoc.fileName}</h3>
                <p className={`text-xs tabular-nums ${subtleText}`}>
                  {previewLoading
                    ? isEn ? "Loading chunks…" : "正在加载分块…"
                    : isEn
                    ? `${previewChunks.length} ${previewChunks.length === 1 ? "chunk" : "chunks"} total`
                    : `共 ${previewChunks.length} 个分块`}
                  {" · 点击空白遮罩或按 Esc 也可关闭"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="px-3 h-9 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5 shrink-0"
                aria-label="关闭分块预览"
              >
                <X className="w-4 h-4" />
                <span>关闭</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {previewLoading && (
                <div className="space-y-3" aria-busy="true" aria-label="分块加载中">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className={`p-3.5 rounded-xl border space-y-2 animate-pulse ${
                        darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                      }`}
                    >
                      <div className="h-3 w-24 rounded bg-slate-500/20" />
                      <div className="h-2.5 w-full rounded bg-slate-500/15" />
                      <div className="h-2.5 w-4/5 rounded bg-slate-500/15" />
                    </div>
                  ))}
                </div>
              )}
              {previewError && (
                <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
                  {previewError}
                </div>
              )}
              {!previewLoading && !previewError && previewChunks.length === 0 && (
                <p className={`text-xs text-center py-8 ${subtleText}`}>暂无分块内容</p>
              )}
              {previewChunks.map((chunk, idx) => (
                <div
                  key={chunk.id}
                  className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                    darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-[#2563EB] tabular-nums">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span>{`第 ${(chunk.chunkIndex ?? idx) + 1} 块`}</span>
                      <code className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${darkMode ? "bg-slate-800 text-slate-300" : "bg-slate-100 text-slate-600"}`} data-no-i18n>
                        {`ID #${chunk.id}`}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(String(chunk.id)).then(() => {
                            setCopiedChunkId(chunk.id);
                            setTimeout(() => setCopiedChunkId((cur) => (cur === chunk.id ? null : cur)), 1500);
                          }).catch(() => showToast("复制失败，请手动选中复制", "error"));
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border border-blue-500/30 hover:bg-blue-500/10"
                        aria-label={`复制分块全局 ID ${chunk.id}`}
                        title="全局分块 ID，可用于评估标注与回归用例"
                      >
                        {copiedChunkId === chunk.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedChunkId === chunk.id ? "已复制" : "复制 ID"}</span>
                      </button>
                    </div>
                    <span className={`text-[10px] font-normal ${subtleText}`}>
                      {`${chunk.content.length} 字符 · 约 ${Math.ceil(chunk.content.length / 2)} tokens`}
                    </span>
                  </div>
                  <p className="leading-relaxed whitespace-pre-wrap">{chunk.content}</p>
                  {chunk.tokenCount !== undefined && (
                    <div className={`text-[10px] ${subtleText}`}>{`服务端标记：${chunk.tokenCount} tokens`}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 原文档预览（文本类内嵌展示） */}
      {originalPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex justify-end"
          onClick={() => setOriginalPreview(null)}
        >
          <div
            className={`w-full max-w-2xl h-full border-l flex flex-col shadow-2xl ${cardBg}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-5 border-b border-inherit flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">{originalPreview.doc.fileName}</h3>
                <p className={`text-xs ${subtleText}`}>
                  原文档预览 · 版本 v{originalPreview.doc.version ?? 1} · 点击空白遮罩或按 Esc 也可关闭
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleDownloadOriginal(originalPreview.doc)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  下载
                </button>
                <button
                  type="button"
                  onClick={() => setOriginalPreview(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5"
                  aria-label="关闭原文档预览"
                >
                  <X className="w-4 h-4" />
                  <span>关闭</span>
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {["md", "markdown"].includes((originalPreview.doc.fileType || "").toLowerCase()) ? (
                <div className="text-xs leading-relaxed">
                  <MarkdownView content={originalPreview.text} />
                </div>
              ) : (
                <pre className="text-xs leading-relaxed whitespace-pre-wrap font-sans">
                  {originalPreview.text}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 批量移动文档 */}
      {moveOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => {
            if (!batchBusy) setMoveOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="批量移动文档"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}
          >
            <h3 className="text-sm font-semibold">批量移动文档</h3>
            <p className={`text-xs ${subtleText}`}>
              {`将选中的 ${selectedDocIds.length} 份文档移动到目标知识库，分块与向量索引一并迁移。`}
            </p>
            <select
              value={moveTargetKb ?? ""}
              aria-invalid={!!moveError}
              aria-describedby={moveError ? "move-target-error" : undefined}
              onChange={(e) => {
                setMoveTargetKb(e.target.value ? Number(e.target.value) : null);
                if (moveError) setMoveError("");
              }}
              className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none ${
                moveError
                  ? "border-[#DC2626] focus:border-[#DC2626]"
                  : "border-slate-300 dark:border-slate-700 focus:border-[#2563EB]"
              }`}
            >
              <option value="">选择目标知识库</option>
              {knowledgeBases
                .filter((k) => k.id !== selectedKbId)
                .map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
            </select>
            {moveError && (
              <p id="move-target-error" role="alert" className="text-[11px] text-[#DC2626]">
                {moveError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveOpen(false)}
                disabled={batchBusy}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleBatchMove}
                disabled={batchBusy}
                aria-busy={batchBusy}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {batchBusy ? "移动中..." : "确认移动"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* P3-19：创建后调整分块参数 */}
      {chunkEditKb && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => setChunkEditKb(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="分块参数编辑"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <h3 className="text-sm font-semibold">分块参数 · {chunkEditKb.name}</h3>
              <button
                type="button"
                onClick={() => setChunkEditKb(null)}
                className="p-1 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭分块参数编辑"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs space-y-1 block">
                <span className={subtleText}>分块大小（字符，200–2000）</span>
                <input
                  type="number"
                  min={200}
                  max={2000}
                  value={chunkEditSize}
                  onChange={(e) => setChunkEditSize(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] tabular-nums"
                />
              </label>
              <label className="text-xs space-y-1 block">
                <span className={subtleText}>{`分块重叠（字符，0–${Math.floor(chunkEditSize / 2)}）`}</span>
                <input
                  type="number"
                  min={0}
                  max={Math.floor(chunkEditSize / 2)}
                  value={chunkEditOverlap}
                  onChange={(e) => setChunkEditOverlap(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] tabular-nums"
                />
              </label>
            </div>
            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              修改仅对之后上传的文档与「重建索引」生效；已有文档如需按新参数分块，请在文档列表点击重建索引。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setChunkEditKb(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveChunkConfig}
                disabled={chunkSaving}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {chunkSaving ? "保存中..." : "保存"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* B-12：删除确认（知识库需输入名称二次确认） */}
      <ConfirmDialog
        open={overwriteTarget != null}
        title="覆盖更新文档"
        description={`知识库中已存在同名文档「${overwriteTarget?.label ?? ""}」。是否用本次上传覆盖为新版本（版本号 +1，旧分块将被重建）？`}
        confirmLabel="覆盖更新"
        onConfirm={handleConfirmOverwrite}
        onCancel={() => setOverwriteTarget(null)}
      />
      <ConfirmDialog
        open={deleteKbTarget != null}
        title="删除知识库"
        description={`将永久删除知识库「${deleteKbTarget?.name ?? ""}」及其全部文档、分块与向量索引，此操作不可恢复。`}
        confirmLabel="永久删除"
        danger
        requireText={deleteKbTarget?.name}
        busy={deleteKbBusy}
        busyLabel="删除中…"
        onConfirm={handleConfirmDeleteKb}
        onCancel={() => {
          if (!deleteKbBusy) setDeleteKbTarget(null);
        }}
      >
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-1.5 text-left">
          <p className="font-medium">关联数据去向说明：</p>
          <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
            <li>关联会话不会被删除，将自动解除与本知识库的绑定并保留聊天记录，删除后可继续提问。</li>
            <li>本知识库专属的评估用例与评估批次记录将一并清理。</li>
            <li>历史链路记录（Traces）会保留并自动解绑本知识库，按保留期策略到期清理。</li>
          </ul>
          {kbImpactLoading ? (
            <p className="text-slate-500 dark:text-slate-400">正在统计关联数据…</p>
          ) : kbImpact ? (
            <p className="font-medium text-amber-800 dark:text-amber-200 tabular-nums">
              {`当前关联：${kbImpact.conversations ?? 0} 个会话 · ${kbImpact.evaluations ?? 0} 条评估 · ${kbImpact.batches ?? 0} 个评估批次 · ${kbImpact.traces ?? 0} 条链路记录`}
            </p>
          ) : kbImpactFailed ? (
            <p className="text-slate-500 dark:text-slate-400">关联统计加载失败，不影响删除确认</p>
          ) : null}
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={deleteDocTarget != null}
        title="删除文档"
        description={`确定要删除文档「${deleteDocTarget?.name ?? ""}」吗？其分块与向量索引将一并删除。`}
        confirmLabel="删除"
        danger
        onConfirm={handleConfirmDeleteDoc}
        onCancel={() => setDeleteDocTarget(null)}
      />
      <ConfirmDialog
        open={batchDeleteOpen}
        title="批量删除文档"
        description={`将删除选中的 ${selectedDocIds.length} 份文档及其分块与向量索引：${
          selectedDocs.slice(0, 3).map((d) => d.fileName).join("、")
        }${selectedDocs.length > 3 ? " 等" : ""}。此操作不可恢复。`}
        confirmLabel={batchDeleting ? "删除中..." : "批量删除"}
        danger
        busy={batchDeleting}
        onConfirm={handleBatchDelete}
        onCancel={() => {
          if (!batchDeleting) setBatchDeleteOpen(false);
        }}
      />
    </div>
  );
}
