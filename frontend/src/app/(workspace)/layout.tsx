"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "../../components/Sidebar";
import {
  loadStoredTheme,
  resolveDark,
  useWorkspaceStore,
} from "../../stores/useWorkspaceStore";
import { api } from "../../lib/api";

const CHANGELOG_VERSION = "v1.4.0";
const CHANGELOG_ITEMS = [
  {
    version: "v1.4.0",
    date: "2026-12-08",
    notes: [
      "回答正文全面支持 Markdown 渲染（标题/表格/代码块/列表），引用角标可点击溯源",
      "MCP 工具注册中心按租户隔离，支持自定义请求头（鉴权）、超时与一键试运行",
      "知识库支持分块参数配置、批量上传、文档重命名与失败重建索引",
      "新增个人中心（改密码/邮箱/注销账号）、开放 API Key 管理与管理员控制台",
      "对话支持搜索、置顶、清空全部与多轮上下文开关；主题支持跟随系统并持久化",
    ],
  },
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
    ],
  },
];

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const {
    username,
    themeMode,
    darkMode,
    setThemeMode,
    setUsername,
    setRole,
    showToast,
    loadKnowledgeBases,
    loadConversations,
    logout,
    toast,
    clearToast,
  } = useWorkspaceStore();
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [restoringSession, setRestoringSession] = useState(false);

  // 主题初始化（B-6 / M-13）：localStorage 持久化 + system 跟随系统并监听变化
  useEffect(() => {
    const stored = loadStoredTheme();
    setThemeMode(stored);
    if (stored === "system") {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const onChange = () => {
        // 直接同步 darkMode，避免整页重置 themeMode
        useWorkspaceStore.setState({ darkMode: media.matches });
      };
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
  }, [setThemeMode]);

  // 同步到 <html> 的 class，供全局 CSS 变量使用
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    const savedUser = localStorage.getItem("nexusrag_user");
    const hasToken = localStorage.getItem("nexusrag_token");
    // cookie 模式下没有本地 token，也视为已登录（由后端 Cookie 通道鉴权）
    if (savedUser && (hasToken || localStorage.getItem("nexusrag_auth_mode") === "cookie")) {
      setUsername(savedUser);
      setRestoringSession(true);
      // 拉取角色（管理员控制台入口用）并校验登录态
      api
        .me()
        .then((profile) => {
          setRole(profile.role);
        })
        .catch(() => {
          // me 失败（401）时 request() 会派发 unauthorized 事件统一处理
        })
        .finally(() => setRestoringSession(false));
      loadKnowledgeBases();
      loadConversations();
      // 恢复上次会话（B-2：刷新后自动回到上次对话）
      const lastConv = localStorage.getItem("nexusrag_last_conversation");
      if (lastConv) {
        useWorkspaceStore.setState({ activeConversationId: Number(lastConv) });
      }
    } else if (savedUser && !hasToken) {
      // cookie 模式登录态未知：先放行，由 me() 探测；失败会跳登录
      setUsername(savedUser);
      setRestoringSession(true);
      api
        .me()
        .then((profile) => {
          setRole(profile.role);
          loadKnowledgeBases();
          loadConversations();
        })
        .catch(() => {
          router.replace("/login");
        })
        .finally(() => setRestoringSession(false));
    } else {
      router.replace("/login");
    }

    const onUnauthorized = () => {
      logout();
      showToast("登录已过期，请重新登录");
      router.replace("/login");
    };
    window.addEventListener("nexusrag:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nexusrag:unauthorized", onUnauthorized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // C-6：版本公告已读标记按用户隔离
  useEffect(() => {
    if (!username) return;
    const seen = localStorage.getItem(`nexusrag_changelog_seen_${username}`);
    if (seen !== CHANGELOG_VERSION) {
      setChangelogOpen(true);
    }
    const onOpenChangelog = () => setChangelogOpen(true);
    window.addEventListener("nexusrag:open-changelog", onOpenChangelog);
    return () => window.removeEventListener("nexusrag:open-changelog", onOpenChangelog);
  }, [username]);

  function handleCloseChangelog() {
    if (username) {
      localStorage.setItem(`nexusrag_changelog_seen_${username}`, CHANGELOG_VERSION);
    }
    setChangelogOpen(false);
  }

  const themeBg = darkMode ? "bg-zinc-950 text-zinc-100" : "bg-zinc-50 text-zinc-900";

  const toastStyles: Record<string, string> = {
    error: "bg-rose-600 text-white",
    success: "bg-emerald-600 text-white",
    info: "bg-blue-600 text-white",
  };

  return (
    <div className={`min-h-screen flex transition-colors duration-200 ${themeBg}`}>
      <Sidebar />
      <main className="flex-1 flex flex-col min-w-0">{children}</main>
      {toast && (
        <div
          role="alert"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg max-w-sm ${
            toastStyles[toast.type] ?? toastStyles.error
          }`}
        >
          <span className="flex-1 min-w-0">{toast.message}</span>
          <button
            type="button"
            onClick={clearToast}
            className="text-white/80 hover:text-white shrink-0"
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
