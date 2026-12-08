"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  Menu,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Wrench,
  X,
} from "lucide-react";
import { api, Citation, streamChat, ToolCallEvent } from "../../../lib/api";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolCalls?: ToolCallEvent[];
  stopped?: boolean;
  error?: string;
  kbUsed?: boolean;
}

export default function ChatPage() {
  const {
    darkMode,
    knowledgeBases,
    selectedKbId,
    setSelectedKbId,
    activeConversationId,
    setActiveConversationId,
    loadConversations,
    streaming,
    setStreaming,
    setSidebarOpen,
  } = useWorkspaceStore();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [topK, setTopK] = useState(4);
  const [coldStartHint, setColdStartHint] = useState(false);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const [activeCitationKey, setActiveCitationKey] = useState<string | null>(null);
  const [previewCitation, setPreviewCitation] = useState<Citation | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // 新建会话时跳过一次 history 拉取，避免空数组覆盖乐观插入的消息
  const skipHistoryLoadRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function loadHistory() {
      if (skipHistoryLoadRef.current) {
        skipHistoryLoadRef.current = false;
        return;
      }
      if (!activeConversationId) {
        setMessages([]);
        return;
      }
      try {
        const list = await api.getMessages(activeConversationId);
        if (!cancelled) {
          setMessages(
            list.map((m) => ({
              id: String(m.id),
              role: m.role,
              content: m.content,
              citations: m.citations,
              toolCalls: m.toolCalls,
            }))
          );
        }
      } catch {
        if (!cancelled) setMessages([]);
      }
    }
    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [activeConversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || streaming) return;
    await submitQuestion(input.trim());
  }

  async function submitQuestion(questionText: string) {
    if (!questionText || streaming) return;
    let convId = activeConversationId;

    if (!convId) {
      try {
        const created = await api.createConversation(
          questionText.slice(0, 30),
          selectedKbId
        );
        convId = created.id;
        skipHistoryLoadRef.current = true;
        setActiveConversationId(created.id);
        loadConversations();
      } catch {
        // fallback to stateless stream if conversation API is unavailable
      }
    }

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: "user",
      content: questionText,
    };
    const assistantId = (Date.now() + 1).toString();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      citations: [],
      kbUsed: selectedKbId != null,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput("");
    setStreaming(true);
    setColdStartHint(false);

    const controller = new AbortController();
    abortRef.current = controller;
    const coldTimer = setTimeout(() => setColdStartHint(true), 3000);

    try {
      await streamChat(
        selectedKbId,
        userMsg.content,
        {
          onCitations: (citations) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, citations } : m))
            );
          },
          onToken: (text) => {
            clearTimeout(coldTimer);
            setColdStartHint(false);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + text } : m
              )
            );
          },
          onToolCall: (toolCall) => {
            clearTimeout(coldTimer);
            setColdStartHint(false);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolCalls: [...(m.toolCalls ?? []), toolCall] }
                  : m
              )
            );
          },
          onDone: () => {
            clearTimeout(coldTimer);
            setColdStartHint(false);
            setStreaming(false);
          },
          onError: (err) => {
            clearTimeout(coldTimer);
            setColdStartHint(false);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      error: err,
                      content: m.content
                        ? `${m.content}\n\n[请求中断：${err}]`
                        : m.content,
                    }
                  : m
              )
            );
            setStreaming(false);
          },
        },
        controller.signal,
        convId,
        topK
      );
    } catch {
      clearTimeout(coldTimer);
      setColdStartHint(false);
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, stopped: true } : m))
      );
      setStreaming(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setColdStartHint(false);
    setMessages((prev) =>
      prev.map((m, idx) =>
        idx === prev.length - 1 && m.role === "assistant" ? { ...m, stopped: true } : m
      )
    );
    setStreaming(false);
  }

  function handleCitationBadgeClick(msgId: string, chunkId: number, citation?: Citation) {
    const key = `${msgId}-${chunkId}`;
    setExpandedCitations((prev) => ({ ...prev, [msgId]: true }));
    setActiveCitationKey((prev) => (prev === key ? null : key));
    if (citation) {
      setPreviewCitation(citation);
    }
  }

  /** 将回答正文中的 [n] 角标渲染为可点击引用标记 */
  function renderInlineCitations(msg: ChatMessage) {
    const parts = msg.content.split(/(\[\d+\])/g);
    return parts.map((part, i) => {
      const match = part.match(/^\[(\d+)\]$/);
      if (match && msg.citations) {
        const idx = Number(match[1]) - 1;
        const citation = msg.citations[idx];
        if (citation) {
          return (
            <button
              key={i}
              type="button"
              onClick={() => handleCitationBadgeClick(msg.id, citation.chunkId, citation)}
              className="inline-flex items-center justify-center align-super mx-0.5 px-1.5 py-0 rounded-full text-[10px] font-semibold leading-none bg-[#2563EB]/15 text-[#2563EB] hover:bg-[#2563EB] hover:text-white transition-colors"
              aria-label={`查看引用来源 ${match[1]}`}
              title={citation.fileName ? `${citation.fileName}（点击查看原文）` : "点击查看引用原文"}
            >
              {match[1]}
            </button>
          );
        }
      }
      return <React.Fragment key={i}>{part}</React.Fragment>;
    });
  }

  function handleExport(format: "md" | "json") {
    if (messages.length === 0) return;
    const filename = `nexusrag-chat-${activeConversationId ?? "session"}.${format}`;
    let content = "";
    let mime = "text/plain;charset=utf-8";
    if (format === "json") {
      content = JSON.stringify({ conversationId: activeConversationId, kbName: currentKbName, messages }, null, 2);
      mime = "application/json;charset=utf-8";
    } else {
      content = `# ${currentKbName}\n\n` + messages.map((m) => {
        const roleLabel = m.role === "user" ? "## 用户" : "## 助手";
        const cites = m.citations && m.citations.length > 0
          ? "\n\n**引用溯源：**\n" + m.citations.map((c, i) => `- [${i + 1}] 文档 #${c.docId} · 分块 #${c.chunkId} (Score: ${c.score.toFixed(4)}): ${c.content}`).join("\n")
          : "";
        return `${roleLabel}\n\n${m.content}${cites}`;
      }).join("\n\n---\n\n");
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopy(msgId: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId((prev) => (prev === msgId ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleRegenerate(assistantIdx: number) {
    if (streaming) return;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        void submitQuestion(messages[i].content);
        break;
      }
    }
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const currentKbName =
    knowledgeBases.find((k) => k.id === selectedKbId)?.name || "智能问答工作台";

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 ${
        darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900"
      }`}
    >
      <header
        className={`h-14 px-4 md:px-6 border-b backdrop-blur-sm flex items-center justify-between gap-4 shrink-0 ${headerBg}`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl hover:bg-slate-500/10 transition-colors"
            aria-label="打开侧边栏"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold truncate">{currentKbName}</h1>
            <p className={`text-[11px] truncate ${subtleText}`}>
              混合检索 + 引用溯源 · SSE 实时流式输出
            </p>
          </div>
        </div>
        {messages.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleExport("md")}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs flex items-center gap-1 transition-colors"
              title="导出 Markdown"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">MD</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport("json")}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs flex items-center gap-1 transition-colors"
              title="导出 JSON"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">JSON</span>
            </button>
          </div>
        )}
      </header>

      {/* 768px centered reading column */}
      <div className="flex-1 overflow-y-auto px-4 py-6 md:py-8">
        <div className="max-w-3xl w-full mx-auto space-y-6">
          {messages.length === 0 && !streaming ? (
            <div className="flex flex-col items-center justify-center text-center py-14 space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#2563EB]/12 text-[#2563EB] flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-semibold tracking-tight">
                基于企业知识库的精准问答
              </h2>
              <p className={`text-xs max-w-md leading-relaxed ${subtleText}`}>
                在下方选择知识库或在知识库管理页上传文档，即可体验向量 + 全文混合检索与引用溯源。
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 w-full max-w-2xl text-left">
                {[
                  "总结当前知识库的核心内容",
                  "列出文档中提到的关键技术指标",
                  "对比不同方案的优缺点与适用场景",
                  "提取文档中的关键步骤与注意事项",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setInput(q);
                      // M-4：点击建议卡片后焦点移到输入框，避免按 Enter 重新触发卡片
                      composerInputRef.current?.focus();
                    }}
                    className={`p-4 rounded-2xl border text-xs leading-relaxed transition-all duration-150 hover:border-[#2563EB]/60 hover:-translate-y-0.5 hover:shadow-sm ${cardBg}`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, msgIdx) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end animate-fade-in-up">
                  <div className="max-w-[82%] rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap bg-[#2563EB] text-white shadow-sm">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex items-start gap-3 animate-fade-in-up group">
                  <div className="w-7 h-7 rounded-lg bg-[#2563EB]/12 text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div
                      className={`rounded-2xl rounded-tl-sm px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap border ${cardBg}`}
                    >
                      {msg.content ? (
                        <>
                          {renderInlineCitations(msg)}
                          {streaming &&
                            msgIdx === messages.length - 1 &&
                            msg.role === "assistant" && (
                              <span className="inline-block w-2 h-4 ml-0.5 align-middle bg-[#2563EB] animate-pulse rounded-sm" aria-hidden="true" />
                            )}
                        </>
                      ) : streaming ? (
                        <div className="space-y-2">
                          <span className={subtleText}>
                            {coldStartHint ? "正在唤醒后端服务与模型，请稍候..." : "思考中..."}
                          </span>
                          {coldStartHint && (
                            <div className="w-48 h-1.5 rounded-full bg-slate-700/40 overflow-hidden">
                              <div className="h-full w-1/3 rounded-full bg-[#2563EB] animate-indeterminate" />
                            </div>
                          )}
                        </div>
                      ) : (
                        ""
                      )}
                      {msg.stopped && (
                        <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-400 text-[11px] font-medium">
                          <span>已停止生成</span>
                        </div>
                      )}
                      {msg.error && (
                        <div
                          role="alert"
                          className="mt-2 flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs"
                        >
                          <span className="flex-1 min-w-0">回答失败：{msg.error}</span>
                          <button
                            type="button"
                            onClick={() => handleRegenerate(msgIdx)}
                            disabled={streaming}
                            className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" />
                            重试
                          </button>
                        </div>
                      )}
                      {!msg.content && !msg.error && !streaming && (
                        <div role="alert" className="text-rose-400 text-xs">
                          回答未生成，请重试
                        </div>
                      )}
                      {msg.kbUsed &&
                        !streaming &&
                        !msg.error &&
                        msg.content &&
                        (!msg.toolCalls || msg.toolCalls.length === 0) &&
                        (!msg.citations || msg.citations.length === 0) && (
                          <div className={`mt-2 text-[11px] ${subtleText}`}>
                            本次回答未引用知识库内容，仅供参考
                          </div>
                        )}
                    </div>

                    {msg.content && !streaming && (
                      <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className={`px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 transition-colors hover:bg-slate-500/10 ${subtleText}`}
                          aria-label="复制回答"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#059669]" />
                              <span className="text-[#059669]">已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>复制</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRegenerate(msgIdx)}
                          className={`px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 transition-colors hover:bg-slate-500/10 ${subtleText}`}
                          aria-label="重新生成"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>重新生成</span>
                        </button>
                      </div>
                    )}

                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.toolCalls.map((tc, tIdx) => (
                          <div
                            key={`${msg.id}-tc-${tIdx}`}
                            className={`px-3 py-2 rounded-xl border text-xs space-y-1 ${cardBg}`}
                          >
                            <div className="flex items-center gap-1.5 font-medium text-[#2563EB]">
                              <Wrench className="w-3.5 h-3.5" />
                              <span>调用工具：{tc.name}</span>
                            </div>
                            {tc.arguments && (
                              <div className={`text-[11px] font-mono break-all ${subtleText}`}>
                                入参：{tc.arguments}
                              </div>
                            )}
                            {tc.result && (
                              <div className={`text-[11px] break-all ${subtleText}`}>
                                返回：{tc.result}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCitations((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className={`inline-flex items-center gap-1 text-xs font-medium ${subtleText} hover:text-[#2563EB] py-0.5 mr-1`}
                          >
                            <span>参考来源 ({msg.citations.length})</span>
                            {expandedCitations[msg.id] ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {msg.citations.map((c, idx) => {
                            const key = `${msg.id}-${c.chunkId}`;
                            const isActive = activeCitationKey === key;
                            return (
                              <button
                                key={c.chunkId}
                                type="button"
                                onClick={() => handleCitationBadgeClick(msg.id, c.chunkId, c)}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums border transition-colors ${
                                  isActive
                                    ? "bg-[#2563EB] text-white border-[#2563EB]"
                                    : darkMode
                                    ? "bg-slate-800 border-slate-700 text-blue-400 hover:border-blue-500/60"
                                    : "bg-blue-50 border-blue-200 text-[#2563EB] hover:border-blue-400"
                                }`}
                              >
                                [{idx + 1}] {c.fileName || `文档 #${c.docId}`}
                              </button>
                            );
                          })}
                        </div>

                        {expandedCitations[msg.id] && (
                          <div className="space-y-2">
                            {msg.citations.map((c, idx) => {
                              const key = `${msg.id}-${c.chunkId}`;
                              const isActive = activeCitationKey === key;
                              return (
                                <div
                                  key={c.chunkId}
                                  className={`p-3 rounded-xl border text-xs transition-colors ${cardBg} ${
                                    isActive ? "ring-1 ring-[#2563EB] border-[#2563EB]" : ""
                                  }`}
                                >
                                  <div className="flex items-center justify-between mb-1 font-medium text-[#2563EB]">
                                    <span className="truncate mr-2" title={c.fileName || undefined}>
                                      [{idx + 1}] {c.fileName || `文档 #${c.docId}`} · Chunk #{c.chunkId}
                                    </span>
                                    <span className="tabular-nums shrink-0">
                                      Score {c.score.toFixed(4)}
                                    </span>
                                  </div>
                                  <p className={`${subtleText} line-clamp-3 leading-relaxed`}>
                                    {c.content}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setPreviewCitation(c)}
                                    className="mt-2 text-[11px] text-[#2563EB] hover:underline"
                                  >
                                    查看原文
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            )
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Docked glassmorphic composer */}
      <div className="px-4 pb-4 pt-2 shrink-0">
        <form
          onSubmit={handleSend}
          className={`max-w-3xl mx-auto rounded-2xl border shadow-lg backdrop-blur-md p-2.5 space-y-2 ${
            darkMode
              ? "bg-[#111827]/85 border-slate-800"
              : "bg-white/85 border-slate-200"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <input
              ref={composerInputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入你的问题，按 Enter 发送..."
              className="flex-1 min-w-[140px] bg-transparent px-3 py-2 text-sm focus:outline-none"
            />
            {coldStartHint && streaming && (
              <span className="text-xs text-[#D97706] px-2 shrink-0">唤醒中…</span>
            )}
            {streaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="px-3.5 h-10 rounded-xl bg-[#DC2626] hover:bg-red-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
                aria-label="停止生成"
                title="停止生成"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="w-10 h-10 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
                aria-label="发送消息"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1 border-t border-inherit">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <Database className={`w-3.5 h-3.5 shrink-0 ${subtleText}`} />
                <select
                  value={selectedKbId ?? ""}
                  onChange={(e) =>
                    setSelectedKbId(e.target.value ? Number(e.target.value) : null)
                  }
                  aria-label="选择知识库"
                  className={`text-xs py-1 pr-2 rounded-md bg-transparent focus:outline-none max-w-[160px] truncate ${subtleText}`}
                >
                  <option value="">不使用知识库</option>
                  {knowledgeBases.map((kb) => (
                    <option key={kb.id} value={kb.id}>
                      {kb.name}
                    </option>
                  ))}
                </select>
              </div>
              <select
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                aria-label="检索 TopK"
                className={`text-xs py-1 px-1.5 rounded-md bg-transparent focus:outline-none ${subtleText}`}
              >
                <option value={4}>Top-4</option>
                <option value={6}>Top-6</option>
                <option value={8}>Top-8</option>
              </select>
            </div>
            <span className={`text-[11px] ${subtleText}`}>
              Enter 发送
            </span>
          </div>
        </form>
      </div>

      {previewCitation && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
          <div className={`w-full max-w-md h-full p-5 border-l flex flex-col gap-4 overflow-y-auto shadow-2xl ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <div>
                <h3 className="text-sm font-semibold">文档分块预览</h3>
                <p className={`text-[11px] ${subtleText}`}>
                  文档 #{previewCitation.docId} · Chunk #{previewCitation.chunkId} · Score {previewCitation.score.toFixed(4)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCitation(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭分块预览"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs leading-relaxed whitespace-pre-wrap flex-1">
              {previewCitation.content}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
