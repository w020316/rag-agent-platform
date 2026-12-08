"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "../../components/Sidebar";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

const CHANGELOG_VERSION = "v1.3.0";
const CHANGELOG_ITEMS = [
  {
    version: "v1.3.0",
    date: "2026-12-08",
    notes: [
      "修复：新建会话后首次提问回答不渲染的问题",
      "引用溯源升级：回答正文 [n] 角标可点击查看原文，参考来源显示文件名与相关性分数",
      "回答失败时给出明确错误提示与一键重试；流式输出新增打字光标",
      "检索新增相关性阈值：未命中知识库时不再返回无关引用",
    ],
  },
  {
    version: "v1.2.0",
    date: "2026-12-06",
    notes: [
      "新增 RAG 检索评估面板（/debug 支持相关/不相关标注与 Precision@K、MRR 计算）",
      "新增文档分块侧滑预览与一键导出对话（Markdown / JSON）",
      "新增全局错误 Toast、SSE 已停止生成标签与冷启动进度条",
      "新增默认管理员账号（由管理员单独发放，请勿在页面展示凭据）",
    ],
  },
  {
    version: "v1.1.0",
    date: "2026-12-05",
    notes: [
      "新增租户级滑动窗口 API 限流过滤器与多格式文档解析（PDF/DOCX/MD）",
      "优化移动端侧边栏 48px 触摸目标",
    ],
  },
];

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { darkMode, setUsername, loadKnowledgeBases, loadConversations, logout, toastMessage, clearToast } =
    useWorkspaceStore();
  const [changelogOpen, setChangelogOpen] = useState(false);

  useEffect(() => {
    const seen = localStorage.getItem("nexusrag_changelog_seen");
    if (seen !== CHANGELOG_VERSION) {
      setChangelogOpen(true);
    }
    const onOpenChangelog = () => setChangelogOpen(true);
    window.addEventListener("nexusrag:open-changelog", onOpenChangelog);
    return () => window.removeEventListener("nexusrag:open-changelog", onOpenChangelog);
  }, []);

  function handleCloseChangelog() {
    localStorage.setItem("nexusrag_changelog_seen", CHANGELOG_VERSION);
    setChangelogOpen(false);
  }

  useEffect(() => {
    const savedUser = localStorage.getItem("nexusrag_user");
    const savedToken = localStorage.getItem("nexusrag_token");
    if (savedUser && savedToken) {
      setUsername(savedUser);
      loadKnowledgeBases();
      loadConversations();
    } else {
      router.replace("/login");
    }

    const onUnauthorized = () => {
      logout();
      router.replace("/login");
    };
    window.addEventListener("nexusrag:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nexusrag:unauthorized", onUnauthorized);
  }, [router, setUsername, loadKnowledgeBases, loadConversations, logout]);

  const themeBg = darkMode ? "bg-zinc-950 text-zinc-100" : "bg-zinc-50 text-zinc-900";

  return (
    <div className={`min-h-screen flex transition-colors duration-200 ${themeBg}`}>
      <Sidebar />
      <main className="flex-1 flex flex-col min-w-0">{children}</main>
      {toastMessage && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-medium shadow-lg"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={clearToast}
            className="text-white/80 hover:text-white"
            aria-label="关闭提示"
          >
            ✕
          </button>
        </div>
      )}
      {changelogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]">
          <div className={`w-full max-w-lg rounded-2xl border p-5 space-y-4 shadow-2xl ${darkMode ? "bg-[#111827] border-slate-800 text-slate-100" : "bg-white border-slate-200 text-slate-900"}`}>
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <h2 className="text-sm font-semibold">版本更新公告</h2>
              <button
                type="button"
                onClick={handleCloseChangelog}
                className="text-xs opacity-70 hover:opacity-100"
                aria-label="关闭公告"
              >
                ✕
              </button>
            </div>
            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
              {CHANGELOG_ITEMS.map((item) => (
                <div key={item.version} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#2563EB]">
                    <span>{item.version}</span>
                    <span className="opacity-70 font-normal">{item.date}</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-xs opacity-85 leading-relaxed">
                    {item.notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleCloseChangelog}
                className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium transition-colors"
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
