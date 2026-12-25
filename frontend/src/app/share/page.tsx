"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, MessageSquare, Sparkles, X } from "lucide-react";
import { api, Citation, ToolCallEvent } from "../../lib/api";
import { formatDateTime } from "../../lib/time";
import { MarkdownView } from "../../components/MarkdownView";
import { AutoTranslate } from "../../components/AutoTranslate";
import { SupportLinks } from "../../components/SupportLinks";
import { loadStoredTheme, resolveDark } from "../../stores/useWorkspaceStore";

interface SharedMessage {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolCalls?: ToolCallEvent[];
  createdAt?: string | null;
}

export default function SharedConversationPage() {
  const [darkMode, setDarkMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [exportedAt, setExportedAt] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [messages, setMessages] = useState<SharedMessage[]>([]);
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [needPassword, setNeedPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [previewCitation, setPreviewCitation] = useState<Citation | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setPreviewCitation(null);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    setDarkMode(resolveDark(loadStoredTheme()));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDarkMode(resolveDark(loadStoredTheme()));
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("token");
    // 安全：拒绝通过 URL ?password= 自动填入或提交密码（避免密码残留浏览器历史/日志），仅允许表单输入走 POST body
    if (params.has("password")) {
      params.delete("password");
      const clean = `${window.location.pathname}?${params.toString()}`;
      window.history.replaceState(null, "", clean);
    }
    if (!t) {
      setError("分享链接缺少 token，请向分享者获取完整链接");
      setLoading(false);
      return;
    }
    setToken(t);
    loadShared(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadShared(t: string, pwd?: string) {
    setLoading(true);
    setPasswordError("");
    try {
      const res = await api.getSharedConversation(t, pwd);
      setTitle(res.title || "共享会话");
      setExportedAt(res.createdAt ?? null);
      setExpiresAt(res.expiresAt ?? null);
      setMessages(Array.isArray(res.messages) ? res.messages : []);
      setNeedPassword(false);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "分享链接无效或已取消";
      if (/访问密码/.test(message)) {
        setNeedPassword(true);
        if (pwd) setPasswordError("访问密码不正确，请重试");
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  }

  function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!password.trim()) {
      setPasswordError("请输入访问密码");
      return;
    }
    loadShared(token, password.trim());
  }

  const pageBg = darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900";
  const cardBg = darkMode ? "bg-[#1E293B] border-slate-800" : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const headerBg = darkMode ? "bg-[#0F172A]/90 border-slate-800" : "bg-white/90 border-slate-200";

  return (
    <div className={`min-h-screen flex flex-col ${pageBg}`}>
      <header className={`h-14 px-4 md:px-6 border-b backdrop-blur-sm flex items-center justify-between shrink-0 sticky top-0 z-10 ${headerBg}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{title || "共享会话"}</div>
            <div className={`text-[11px] ${subtleText}`}>NexusRAG 只读分享</div>
          </div>
        </div>
        <Link
          href="/login"
          className="px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium transition-colors shrink-0"
        >
          进入工作台
        </Link>
      </header>

      <div className="flex-1 p-4 md:p-8 max-w-3xl w-full mx-auto space-y-4">
        {loading && <p className={`text-xs text-center py-14 ${subtleText}`}>正在加载共享会话...</p>}
        {!loading && error && (
          <div className={`p-5 rounded-2xl border text-center space-y-2 ${cardBg}`}>
            <AlertCircle className="w-8 h-8 mx-auto text-[#DC2626]" />
            <div className="text-sm font-semibold">无法查看该分享</div>
            <p className={`text-xs ${subtleText}`}>{error}</p>
          </div>
        )}
        {!loading && !error && needPassword && (
          <form onSubmit={handlePasswordSubmit} className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
            <div className="text-sm font-semibold">该分享已设置访问密码</div>
            <p className={`text-xs ${subtleText}`}>请输入分享者提供的访问密码后查看内容。</p>
            <div className="flex gap-2">
              <input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError("");
                }}
                placeholder="访问密码"
                autoFocus
                className="flex-1 px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white"
              >
                查看
              </button>
            </div>
            {passwordError && <p className="text-[11px] text-[#DC2626]">{passwordError}</p>}
          </form>
        )}
        {!loading && !error && !needPassword && (
          <>
            <div className={`px-4 py-3 rounded-xl border text-[11px] ${cardBg} ${subtleText}`}>
              <span>{`只读分享 · 共 ${messages.length} 条消息`}</span>
              {exportedAt ? <span>{` · 创建于 ${formatDateTime(exportedAt)}`}</span> : null}
              {expiresAt ? (
                <span>{` · 链接有效期至 ${formatDateTime(expiresAt)}`}</span>
              ) : (
                <span> · 链接永久有效</span>
              )}
            </div>
            <div className={`px-4 py-3 rounded-xl border text-[11px] leading-relaxed space-y-1 ${cardBg} ${subtleText}`}>
              <p>隐私提示：本页内容由分享者主动公开，可能包含企业内部信息，请勿转发到公开渠道。</p>
              <p>若发现此分享包含误发的敏感信息，请联系分享人立即关闭分享；如无法联系分享人，可通过下方渠道提交不含敏感原文的举报说明：</p>
              <SupportLinks />
            </div>
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`p-4 rounded-2xl border ${cardBg}`}
              >
                <div className={`text-[11px] font-semibold mb-1.5 flex items-center gap-1.5 ${
                  m.role === "user" ? subtleText : "text-[#2563EB]"
                }`}>
                  <MessageSquare className="w-3.5 h-3.5" />
                  {m.role === "user" ? "用户" : "Nexus 助手"}
                </div>
                <MarkdownView
                  content={m.content}
                  citations={m.citations}
                  onCitationClick={(num) => {
                    const c = m.citations?.[num - 1];
                    if (c) setPreviewCitation(c);
                  }}
                />
                {m.toolCalls && m.toolCalls.length > 0 && (
                  <details className={`mt-3 pt-2 border-t border-inherit text-[11px] ${subtleText}`}>
                    <summary className="cursor-pointer font-medium select-none">
                      {`工具调用（${m.toolCalls.length}）`}
                    </summary>
                    <div className="mt-1.5 space-y-1.5">
                      {m.toolCalls.map((tc, ti) => (
                        <div key={`${tc.name}-${ti}`} className="rounded-lg border border-inherit px-2.5 py-1.5">
                          <div className="font-medium break-all">{tc.name}</div>
                          {tc.arguments && (
                            <div className="mt-0.5 break-all opacity-80 whitespace-pre-wrap line-clamp-3">
                              参数：{tc.arguments.length > 200 ? `${tc.arguments.slice(0, 200)}…` : tc.arguments}
                            </div>
                          )}
                          {tc.result && (
                            <div className="mt-0.5 break-all opacity-80 whitespace-pre-wrap line-clamp-3">
                              结果：{tc.result.length > 200 ? `${tc.result.slice(0, 200)}…` : tc.result}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {m.citations && m.citations.length > 0 && (
                  <div className={`mt-3 pt-2 border-t border-inherit text-[11px] space-y-1 ${subtleText}`}>
                    <div className="font-medium">参考来源</div>
                    {m.citations.map((c, ci) => (
                      <button
                        key={`${c.chunkId}-${ci}`}
                        type="button"
                        onClick={() => setPreviewCitation(c)}
                        className="block w-full text-left truncate rounded-md px-1 -mx-1 hover:text-[#2563EB] hover:bg-[#2563EB]/5 transition-colors"
                        title="点击查看引用原文"
                      >
                        {`[${ci + 1}] ${c.fileName ? `${c.fileName} · ` : ""}分块 #${c.chunkIndex != null ? c.chunkIndex + 1 : c.chunkId} · 相关度 ${c.score.toFixed(4)}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {messages.length === 0 && (
              <p className={`text-xs text-center py-10 ${subtleText}`}>该会话暂无可展示的消息</p>
            )}
          </>
        )}
      </div>
      {previewCitation && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => setPreviewCitation(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="文档分块预览"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md h-full p-5 border-l flex flex-col gap-4 overflow-y-auto shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold break-all">
                  {previewCitation.fileName || `文档 #${previewCitation.docId}`}
                </h3>
                <p className={`text-[11px] ${subtleText}`}>
                  {previewCitation.fileName ? `文档 #${previewCitation.docId} · ` : ""}
                  {previewCitation.chunkIndex != null
                    ? `第 ${previewCitation.chunkIndex + 1} 块`
                    : `Chunk #${previewCitation.chunkId}`}
                  {" · Score "}
                  {previewCitation.score.toFixed(4)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCitation(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 shrink-0"
                aria-label="关闭分块预览"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs leading-relaxed flex-1">
              <MarkdownView content={previewCitation.content} />
            </div>
          </div>
        </div>
      )}
      <AutoTranslate />
    </div>
  );
}
