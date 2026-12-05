"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  FileText,
  Menu,
  Moon,
  Plus,
  Send,
  Sparkles,
  Sun,
  Upload,
  X,
  ChevronDown,
  ChevronUp,
  LogOut,
  Square,
} from "lucide-react";
import { api, Citation, KbDocument, KnowledgeBase, streamChat } from "../lib/api";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
}

export default function WorkspacePage() {
  const [darkMode, setDarkMode] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [username, setUsername] = useState<string | null>(null);
  const [authModal, setAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authForm, setAuthForm] = useState({ username: "", password: "" });
  const [authError, setAuthError] = useState("");

  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [selectedKbId, setSelectedKbId] = useState<number | null>(null);
  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [newKbName, setNewKbName] = useState("");
  const [showNewKb, setShowNewKb] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [coldStartHint, setColdStartHint] = useState(false);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const savedUser = localStorage.getItem("nexusrag_user");
    const savedToken = localStorage.getItem("nexusrag_token");
    if (savedUser && savedToken) {
      setUsername(savedUser);
      loadKbs();
    } else {
      setAuthModal(true);
    }
    const onUnauthorized = () => {
      setUsername(null);
      setAuthModal(true);
    };
    window.addEventListener("nexusrag:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nexusrag:unauthorized", onUnauthorized);
  }, []);

  useEffect(() => {
    if (!selectedKbId) return;
    const hasPending = docs.some((d) => d.status === "PENDING" || d.status === "PROCESSING");
    if (!hasPending) return;
    const timer = setInterval(() => {
      loadDocs(selectedKbId);
    }, 3000);
    return () => clearInterval(timer);
  }, [selectedKbId, docs]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function loadKbs() {
    try {
      const list = await api.listKbs();
      setKbs(list);
      if (list.length > 0 && !selectedKbId) {
        setSelectedKbId(list[0].id);
        loadDocs(list[0].id);
      }
    } catch {
      // ignore if not logged in
    }
  }

  async function loadDocs(kbId: number) {
    try {
      const list = await api.listDocs(kbId);
      setDocs(list);
    } catch {
      setDocs([]);
    }
  }

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    try {
      const res =
        authMode === "login"
          ? await api.login(authForm.username, authForm.password)
          : await api.register(authForm.username, authForm.password);
      localStorage.setItem("nexusrag_token", res.token);
      localStorage.setItem("nexusrag_user", res.username);
      setUsername(res.username);
      setAuthModal(false);
      loadKbs();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "认证失败");
    }
  }

  function handleLogout() {
    localStorage.removeItem("nexusrag_token");
    localStorage.removeItem("nexusrag_user");
    setUsername(null);
    setKbs([]);
    setDocs([]);
    setMessages([]);
    setAuthModal(true);
  }

  async function handleCreateKb(e: React.FormEvent) {
    e.preventDefault();
    if (!newKbName.trim()) return;
    const kb = await api.createKb(newKbName.trim(), "");
    setKbs((prev) => [kb, ...prev]);
    setSelectedKbId(kb.id);
    setDocs([]);
    setNewKbName("");
    setShowNewKb(false);
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedKbId) return;
    const doc = await api.uploadDoc(selectedKbId, file);
    setDocs((prev) => [doc, ...prev]);
    e.target.value = "";
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || streaming) return;

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: "user",
      content: input.trim(),
    };
    const assistantId = (Date.now() + 1).toString();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      citations: [],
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
                m.id === assistantId ? { ...m, content: `请求出错：${err}` } : m
              )
            );
            setStreaming(false);
          },
        },
        controller.signal
      );
    } catch {
      clearTimeout(coldTimer);
      setColdStartHint(false);
      setStreaming(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setColdStartHint(false);
    setStreaming(false);
  }

  const themeBg = darkMode ? "bg-zinc-950 text-zinc-100" : "bg-zinc-50 text-zinc-900";
  const panelBg = darkMode ? "bg-zinc-900/70 border-zinc-800" : "bg-white border-zinc-200";
  const subtleText = darkMode ? "text-zinc-400" : "text-zinc-500";

  return (
    <div className={`min-h-screen flex transition-colors duration-200 ${themeBg}`}>
      {/* Mobile/Tablet Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar: Knowledge Base & Documents */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-72 border-r flex flex-col transition-transform duration-200 ${panelBg} ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="h-16 px-4 border-b border-inherit flex items-center justify-between">
          <div className="flex items-center gap-2.5 font-semibold tracking-tight">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <span>NexusRAG</span>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden min-w-[48px] min-h-[48px] flex items-center justify-center"
            aria-label="关闭侧边栏"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-6">
          {/* Knowledge Base Section */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className={`text-xs font-medium uppercase tracking-wider ${subtleText}`}>
                知识库
              </span>
              <button
                onClick={() => setShowNewKb(!showNewKb)}
                className="min-w-[48px] min-h-[48px] -mr-2 rounded-md hover:bg-zinc-800/50 flex items-center justify-center"
                title="新建知识库"
                aria-label="新建知识库"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {showNewKb && (
              <form onSubmit={handleCreateKb} className="mb-3 flex gap-2">
                <input
                  value={newKbName}
                  onChange={(e) => setNewKbName(e.target.value)}
                  placeholder="知识库名称"
                  className="flex-1 px-2.5 py-1.5 text-sm rounded-md bg-transparent border border-zinc-700 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-500"
                >
                  创建
                </button>
              </form>
            )}

            <div className="space-y-1">
              {kbs.length === 0 ? (
                <p className={`text-xs py-2 ${subtleText}`}>暂无知识库，点击右上角 + 创建</p>
              ) : (
                kbs.map((kb) => (
                  <button
                    key={kb.id}
                    onClick={() => {
                      setSelectedKbId(kb.id);
                      loadDocs(kb.id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-lg text-sm flex items-center gap-2.5 transition-colors ${
                      selectedKbId === kb.id
                        ? "bg-emerald-500/15 text-emerald-400 font-medium"
                        : "hover:bg-zinc-800/40"
                    }`}
                  >
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span className="truncate">{kb.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Documents Section */}
          {selectedKbId && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className={`text-xs font-medium uppercase tracking-wider ${subtleText}`}>
                  文档列表
                </span>
                <label className="cursor-pointer inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 px-2 py-1 rounded-md hover:bg-emerald-500/10">
                  <Upload className="w-3.5 h-3.5" />
                  <span>上传</span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md,.csv,.json"
                    onChange={handleUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="space-y-1.5">
                {docs.length === 0 ? (
                  <p className={`text-xs py-2 ${subtleText}`}>支持上传 .pdf / .docx / .md / .txt 文档</p>
                ) : (
                  docs.map((doc) => (
                    <div
                      key={doc.id}
                      className="px-3 py-2 rounded-lg border border-inherit text-xs flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                        <span className="truncate">{doc.fileName}</span>
                      </div>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          doc.status === "READY"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : doc.status === "FAILED"
                            ? "bg-red-500/15 text-red-400"
                            : "bg-amber-500/15 text-amber-400"
                        }`}
                      >
                        {doc.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Footer */}
        <div className="p-4 border-t border-inherit flex items-center justify-between text-sm">
          <span className="truncate font-medium">{username || "未登录"}</span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="min-w-[48px] min-h-[48px] rounded-lg hover:bg-zinc-800/40 flex items-center justify-center shrink-0"
              aria-label="切换主题"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {username && (
              <button
                onClick={handleLogout}
                className="min-w-[48px] min-h-[48px] rounded-lg hover:bg-zinc-800/40 flex items-center justify-center text-zinc-400 hover:text-red-400 shrink-0"
                aria-label="退出登录"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Chat Area */}
      <main className="flex-1 flex flex-col min-w-0">
        <header className={`h-16 px-4 md:px-6 border-b flex items-center justify-between ${panelBg}`}>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center"
              aria-label="打开侧边栏"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-sm font-semibold">
                {kbs.find((k) => k.id === selectedKbId)?.name || "智能问答工作台"}
              </h1>
              <p className={`text-xs ${subtleText}`}>
                LangChain4j + pgvector 混合检索 · SSE 实时流式响应
              </p>
            </div>
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-6 max-w-4xl w-full mx-auto">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-semibold">基于企业知识库的精准问答</h2>
              <p className={`text-sm max-w-md ${subtleText}`}>
                在左侧选择或创建一个知识库并上传文档，即可体验向量 + 全文混合检索与引用溯源。
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 w-full max-w-2xl text-left">
                {[
                  "总结当前知识库的核心内容",
                  "列出文档中提到的关键技术指标",
                  "对比不同方案的优缺点与适用场景",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setInput(q)}
                    className={`p-3.5 rounded-xl border text-xs leading-relaxed transition-all duration-150 hover:border-emerald-500/60 hover:-translate-y-0.5 ${panelBg}`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-emerald-600 text-white"
                      : `${panelBg} border`
                  }`}
                >
                  {msg.content || (streaming && msg.role === "assistant" ? "思考中..." : "")}
                </div>

                {msg.citations && msg.citations.length > 0 && (
                  <div className="mt-2 max-w-[85%] w-full">
                    <button
                      onClick={() =>
                        setExpandedCitations((prev) => ({
                          ...prev,
                          [msg.id]: !prev[msg.id],
                        }))
                      }
                      className={`inline-flex items-center gap-1.5 text-xs ${subtleText} hover:text-emerald-400 py-1`}
                    >
                      <span>参考来源 ({msg.citations.length} 条命中)</span>
                      {expandedCitations[msg.id] ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {expandedCitations[msg.id] && (
                      <div className="mt-1.5 space-y-2">
                        {msg.citations.map((c, idx) => (
                          <div
                            key={c.chunkId}
                            className={`p-3 rounded-xl border text-xs ${panelBg}`}
                          >
                            <div className="flex items-center justify-between mb-1 text-emerald-400 font-medium">
                              <span>
                                [{idx + 1}] 文档 #{c.docId}
                              </span>
                              <span>RRF: {c.score.toFixed(4)}</span>
                            </div>
                            <p className={`${subtleText} line-clamp-3`}>{c.content}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <div className="p-4 md:p-6 border-t border-inherit">
          <form
            onSubmit={handleSend}
            className={`max-w-4xl mx-auto flex items-center gap-2 p-2 rounded-2xl border ${panelBg}`}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入你的问题，按 Enter 发送..."
              className="flex-1 bg-transparent px-3 py-2.5 text-sm focus:outline-none"
            />
            {coldStartHint && streaming && (
              <span className="text-xs text-amber-400 px-2 shrink-0">唤醒中…</span>
            )}
            {streaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="min-w-[48px] min-h-[48px] rounded-xl bg-red-600/90 hover:bg-red-500 text-white flex items-center justify-center transition-colors shrink-0"
                aria-label="停止生成"
                title="停止生成"
              >
                <Square className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="min-w-[48px] min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
                aria-label="发送消息"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </form>
        </div>
      </main>

      {/* Auth Modal */}
      {authModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-2xl border p-6 space-y-5 ${panelBg}`}>
            <div>
              <h2 className="text-lg font-semibold">
                {authMode === "login" ? "登录 NexusRAG" : "注册新账号"}
              </h2>
              <p className={`text-xs mt-1 ${subtleText}`}>
                多租户隔离知识库 · 零成本本地/云端部署
              </p>
            </div>
            <form onSubmit={handleAuth} className="space-y-3">
              <input
                required
                value={authForm.username}
                onChange={(e) => setAuthForm({ ...authForm, username: e.target.value })}
                placeholder="用户名"
                className="w-full px-3 py-2.5 text-sm rounded-xl bg-transparent border border-zinc-700 focus:outline-none focus:border-emerald-500"
              />
              <input
                required
                type="password"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                placeholder="密码"
                className="w-full px-3 py-2.5 text-sm rounded-xl bg-transparent border border-zinc-700 focus:outline-none focus:border-emerald-500"
              />
              {authError && <p className="text-xs text-red-400">{authError}</p>}
              <button
                type="submit"
                className="w-full min-h-[48px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors"
              >
                {authMode === "login" ? "登录" : "注册并进入"}
              </button>
            </form>
            <button
              onClick={() => setAuthMode(authMode === "login" ? "register" : "login")}
              className={`w-full min-h-[48px] text-center text-xs ${subtleText} hover:text-emerald-400`}
            >
              {authMode === "login" ? "没有账号？点击注册" : "已有账号？点击登录"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
