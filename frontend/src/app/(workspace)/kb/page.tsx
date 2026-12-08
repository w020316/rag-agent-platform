"use client";

import React, { useEffect, useRef, useState } from "react";
import { BookOpen, FileText, Menu, Plus, Trash2, Upload, X } from "lucide-react";
import { api, DocumentChunk, KbDocument } from "../../../lib/api";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

export default function KnowledgeBasePage() {
  const {
    darkMode,
    knowledgeBases,
    selectedKbId,
    setKnowledgeBases,
    setSelectedKbId,
    setSidebarOpen,
    showToast,
  } = useWorkspaceStore();

  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [newKbName, setNewKbName] = useState("");
  const [newKbDesc, setNewKbDesc] = useState("");
  const [showNewKb, setShowNewKb] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<KbDocument | null>(null);
  const [previewChunks, setPreviewChunks] = useState<DocumentChunk[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const docsLoadFailedRef = useRef(false);

  async function loadDocs(kbId: number) {
    try {
      const list = await api.listDocs(kbId);
      docsLoadFailedRef.current = false;
      setDocs(list);
    } catch (err) {
      setDocs([]);
      // L-9：加载失败（可能为后端冷启动）给出统一可见提示；轮询期间只提示一次，避免 toast 刷屏
      if (!docsLoadFailedRef.current) {
        docsLoadFailedRef.current = true;
        showToast(err instanceof Error ? err.message : "加载文档列表失败，后端可能正在唤醒中");
      }
    }
  }

  useEffect(() => {
    if (selectedKbId) {
      loadDocs(selectedKbId);
    } else {
      setDocs([]);
    }
  }, [selectedKbId]);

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

  async function handleCreateKb(e: React.FormEvent) {
    e.preventDefault();
    if (!newKbName.trim()) {
      // M-8：空名称提交时给出明确反馈，而非静默无响应
      showToast("请输入知识库名称后再创建");
      return;
    }
    try {
      const kb = await api.createKb(newKbName.trim(), newKbDesc.trim());
      setKnowledgeBases([kb, ...knowledgeBases]);
      setSelectedKbId(kb.id);
      setDocs([]);
      setNewKbName("");
      setNewKbDesc("");
      setShowNewKb(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "创建知识库失败");
    }
  }

  async function uploadFile(file: File) {
    if (!selectedKbId) return;
    try {
      const doc = await api.uploadDoc(selectedKbId, file);
      setDocs((prev) => [doc, ...prev]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "上传文档失败");
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadFile(file);
    e.target.value = "";
  }

  async function handleDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await uploadFile(file);
    }
  }

  async function handleDeleteKb(e: React.MouseEvent, kbId: number, kbName: string) {
    e.stopPropagation();
    if (!window.confirm(`确定要删除知识库「${kbName}」及其所有文档吗？`)) return;
    try {
      await api.deleteKnowledgeBase(kbId);
      const remaining = knowledgeBases.filter((k) => k.id !== kbId);
      setKnowledgeBases(remaining);
      if (selectedKbId === kbId) {
        setSelectedKbId(remaining.length > 0 ? remaining[0].id : null);
        setDocs([]);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除知识库失败");
    }
  }

  async function handleDeleteDoc(e: React.MouseEvent, docId: number, fileName: string) {
    e.stopPropagation();
    if (!selectedKbId) return;
    if (!window.confirm(`确定要删除文档「${fileName}」吗？`)) return;
    // L-3：乐观移除，删除后立即从列表消失，与知识库删除表现一致
    const snapshot = docs;
    setDocs((prev) => prev.filter((d) => d.id !== docId));
    if (previewDoc?.id === docId) {
      setPreviewDoc(null);
    }
    try {
      await api.deleteDocument(selectedKbId, docId);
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
      setPreviewError(err instanceof Error ? err.message : "加载分片失败");
    } finally {
      setPreviewLoading(false);
    }
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const selectedKb = knowledgeBases.find((k) => k.id === selectedKbId);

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
              创建知识库并上传多格式文档，自动切片并构建向量索引
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowNewKb((v) => !v)}
          className="px-3 sm:px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span className="whitespace-nowrap">新建知识库</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl w-full mx-auto space-y-6">
        {/* KPI Summary Bar */}
        <div className="grid grid-cols-3 gap-3">
          <div className={`p-4 rounded-2xl border ${cardBg}`}>
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
              知识库总数
            </div>
            <div className="text-xl font-semibold tabular-nums mt-1">
              {knowledgeBases.length}
            </div>
          </div>
          <div className={`p-4 rounded-2xl border ${cardBg}`}>
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
              当前文档数
            </div>
            <div className="text-xl font-semibold tabular-nums mt-1">
              {docs.length}
            </div>
          </div>
          <div className={`p-4 rounded-2xl border ${cardBg}`}>
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
              已就绪 (READY)
            </div>
            <div className="text-xl font-semibold tabular-nums text-[#059669] mt-1">
              {docs.filter((d) => d.status === "READY").length}
            </div>
          </div>
        </div>

        {showNewKb && (
          <form
            onSubmit={handleCreateKb}
            className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={newKbName}
                onChange={(e) => setNewKbName(e.target.value)}
                placeholder="知识库名称"
                className="px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
              <input
                value={newKbDesc}
                onChange={(e) => setNewKbDesc(e.target.value)}
                placeholder="描述（可选）"
                className="px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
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
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white"
              >
                创建
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* KB Cards */}
          <div className="space-y-2.5">
            <h2 className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
              知识库列表 ({knowledgeBases.length})
            </h2>
            {knowledgeBases.length === 0 ? (
              <div className={`p-4 rounded-xl border text-xs ${cardBg} ${subtleText}`}>
                暂无知识库，点击右上角「新建知识库」创建。
              </div>
            ) : (
              <div className="space-y-2">
                {knowledgeBases.map((kb) => {
                  const active = selectedKbId === kb.id;
                  return (
                    <div
                      key={kb.id}
                      onClick={() => setSelectedKbId(kb.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") setSelectedKbId(kb.id);
                      }}
                      className={`group w-full text-left px-3.5 py-3 rounded-xl border text-sm flex items-start justify-between gap-2.5 cursor-pointer transition-all ${
                        active
                          ? "bg-[#2563EB]/10 border-[#2563EB] text-[#2563EB] font-medium shadow-sm"
                          : `${cardBg} hover:border-slate-400 dark:hover:border-slate-600`
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <BookOpen className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="truncate">{kb.name}</div>
                          {kb.description && (
                            <div className={`text-xs truncate mt-0.5 ${subtleText}`}>
                              {kb.description}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteKb(e, kb.id, kb.name)}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-all shrink-0"
                        aria-label={`删除知识库 ${kb.name}`}
                        title="删除知识库"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upload Zone + Document List */}
          <div className="md:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
                {selectedKb ? `${selectedKb.name} · 文档列表` : "文档列表"}
              </h2>
            </div>

            {selectedKbId && (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-center gap-1.5 p-5 rounded-2xl border-2 border-dashed cursor-pointer transition-colors text-center ${
                  dragging
                    ? "border-[#2563EB] bg-[#2563EB]/10"
                    : `${cardBg} border-slate-300 dark:border-slate-700 hover:border-[#2563EB]/60`
                }`}
              >
                <Upload className="w-5 h-5 text-[#2563EB]" />
                <span className="text-xs font-medium">
                  拖拽文件到此处，或点击选择上传
                </span>
                <span className={`text-[11px] ${subtleText}`}>
                  支持 .pdf / .docx / .md / .txt / .csv / .json
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.md,.csv,.json"
                  onChange={handleUpload}
                  className="hidden"
                />
              </label>
            )}

            {!selectedKbId ? (
              <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
                请先在左侧选择或创建一个知识库
              </div>
            ) : docs.length === 0 ? (
              <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
                暂无文档，上传后将自动切片并构建向量索引
              </div>
            ) : (
              <div className="space-y-2">
                {docs.map((doc) => (
                  <div
                    key={doc.id}
                    onClick={() => handlePreviewDoc(doc)}
                    className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${cardBg} ${
                      doc.status === "READY"
                        ? "cursor-pointer hover:border-[#2563EB]/60 transition-colors"
                        : ""
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className={`w-4 h-4 shrink-0 ${subtleText}`} />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{doc.fileName}</div>
                        <div className={`text-[11px] tabular-nums ${subtleText}`}>
                          {doc.fileType} · {doc.chunkCount} 个分片
                          {doc.errorMessage ? ` · ${doc.errorMessage}` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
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
                          ? "已就绪 READY"
                          : doc.status === "FAILED"
                          ? "失败 FAILED"
                          : doc.status === "PENDING"
                          ? "排队中"
                          : (doc.status as string) === "PARSING"
                          ? "解析中"
                          : (doc.status as string) === "CHUNKING"
                          ? "切片中"
                          : (doc.status as string) === "EMBEDDING"
                          ? "向量化中"
                          : "处理中"}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteDoc(e, doc.id, doc.fileName)}
                        className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors"
                        aria-label={`删除文档 ${doc.fileName}`}
                        title="删除文档"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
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
                  共 {previewChunks.length} 个分片
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-slate-500/10 flex items-center justify-center"
                aria-label="关闭分片预览"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {previewLoading && (
                <p className={`text-xs text-center py-8 ${subtleText}`}>加载分片中...</p>
              )}
              {previewError && (
                <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
                  {previewError}
                </div>
              )}
              {!previewLoading && !previewError && previewChunks.length === 0 && (
                <p className={`text-xs text-center py-8 ${subtleText}`}>暂无分片内容</p>
              )}
              {previewChunks.map((chunk, idx) => (
                <div
                  key={chunk.id}
                  className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                    darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between font-medium text-[#2563EB] tabular-nums">
                    <span>Chunk #{chunk.chunkIndex ?? idx + 1}</span>
                    {chunk.tokenCount !== undefined && (
                      <span className={subtleText}>{chunk.tokenCount} tokens</span>
                    )}
                  </div>
                  <p className="leading-relaxed whitespace-pre-wrap">{chunk.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
