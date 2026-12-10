"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, MessageSquare, Sparkles } from "lucide-react";
import { api, Citation } from "../../lib/api";
import { formatDateTime } from "../../lib/time";
import { MarkdownView } from "../../components/MarkdownView";
import { loadStoredTheme, resolveDark } from "../../stores/useWorkspaceStore";

interface SharedMessage {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  createdAt?: string | null;
}

export default function SharedConversationPage() {
  const [darkMode, setDarkMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [exportedAt, setExportedAt] = useState<string | null>(null);
  const [messages, setMessages] = useState<SharedMessage[]>([]);

  useEffect(() => {
    setDarkMode(resolveDark(loadStoredTheme()));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDarkMode(resolveDark(loadStoredTheme()));
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setError("分享链接缺少 token，请向分享者获取完整链接");
      setLoading(false);
      return;
    }
    api
      .getSharedConversation(token)
      .then((res) => {
        setTitle(res.title || "共享会话");
        setExportedAt(res.createdAt ?? null);
        setMessages(Array.isArray(res.messages) ? res.messages : []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "分享链接无效或已取消");
      })
      .finally(() => setLoading(false));
  }, []);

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
        {!loading && !error && (
          <>
            <div className={`px-4 py-3 rounded-xl border text-[11px] ${cardBg} ${subtleText}`}>
              只读分享 · 共 {messages.length} 条消息
              {exportedAt ? ` · 创建于 ${formatDateTime(exportedAt)}` : ""}
            </div>
            <div className={`px-4 py-3 rounded-xl border text-[11px] leading-relaxed ${cardBg} ${subtleText}`}>
              隐私提示：本页内容由分享者主动公开，可能包含企业内部信息，请勿转发到公开渠道。
              如发现敏感信息被误分享，请联系分享者取消分享，或通过
              <a href="mailto:1181264839@qq.com" className="text-[#2563EB] hover:underline mx-0.5">
                1181264839@qq.com
              </a>
              联系平台处理。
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
                <MarkdownView content={m.content} citations={m.citations} />
                {m.citations && m.citations.length > 0 && (
                  <div className={`mt-3 pt-2 border-t border-inherit text-[11px] space-y-1 ${subtleText}`}>
                    <div className="font-medium">参考来源</div>
                    {m.citations.map((c, ci) => (
                      <div key={`${c.chunkId}-${ci}`} className="truncate">
                        [{ci + 1}] {c.fileName ? `${c.fileName} · ` : ""}分块 #{c.chunkId} · 相关度 {c.score.toFixed(4)}
                      </div>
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
    </div>
  );
}
