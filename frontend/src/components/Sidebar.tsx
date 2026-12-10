"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Bug,
  Check,
  CircleHelp,
  Eraser,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { useWorkspaceStore, type ThemeMode } from "../stores/useWorkspaceStore";

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: React.ElementType }[] = [
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
  { value: "system", label: "跟随系统", icon: Monitor },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();

  const {
    username,
    role,
    darkMode,
    sidebarOpen,
    conversations,
    activeConversationId,
    setSidebarOpen,
    setConversations,
    setActiveConversationId,
    themeMode,
    setThemeMode,
    showToast,
    logout,
  } = useWorkspaceStore();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [searchText, setSearchText] = useState("");
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; title: string } | null>(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const panelBg = darkMode
    ? "bg-[#111827] border-slate-800/80 text-slate-100"
    : "bg-white border-slate-200/80 text-slate-900";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const hoverItem = darkMode ? "hover:bg-slate-800/70" : "hover:bg-slate-100/80";

  // M-9：对话搜索（前端过滤，标题匹配）
  const filteredConversations = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    if (!keyword) return conversations;
    return conversations.filter(
      (c) => (c.title || "").toLowerCase().includes(keyword) || String(c.id).includes(keyword)
    );
  }, [conversations, searchText]);

  function handleNewChat() {
    setActiveConversationId(null);
    setSidebarOpen(false);
    if (pathname !== "/chat") {
      router.push("/chat");
    }
  }

  function handleSelectConversation(id: number) {
    setActiveConversationId(id);
    setSidebarOpen(false);
    if (pathname !== "/chat") {
      router.push("/chat");
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      // 必须等待 Cookie 清除完成再跳转，否则登录页会探测到旧登录态并跳回工作台
      await logout();
      router.replace("/login");
    } finally {
      setLoggingOut(false);
    }
  }

  const navItems = [
    { href: "/chat", label: "智能问答", icon: MessageSquare },
    { href: "/kb", label: "知识库管理", icon: BookOpen },
    { href: "/team", label: "团队成员", icon: Users },
    { href: "/debug", label: "检索调试", icon: Bug },
    { href: "/tools", label: "MCP 工具", icon: Wrench },
  ];
  const secondaryNav = [
    { href: "/settings", label: "个人中心", icon: Settings },
    { href: "/help", label: "帮助与文档", icon: CircleHelp },
  ];
  if (role === "admin") {
    secondaryNav.unshift({ href: "/admin", label: "管理控制台", icon: ShieldCheck });
  }

  async function handleSaveRename(id: number) {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    try {
      const updated = await api.renameConversation(id, trimmed);
      setConversations(
        conversations.map((c) => (c.id === id ? { ...c, title: updated.title || trimmed } : c))
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重命名对话失败");
    } finally {
      setEditingId(null);
    }
  }

  async function handleTogglePin(id: number, pinned: boolean) {
    try {
      await api.pinConversation(id, pinned);
      setConversations(conversations.map((c) => (c.id === id ? { ...c, pinned } : c)));
      showToast(pinned ? "已置顶该对话" : "已取消置顶", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "置顶操作失败");
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteConversation(id);
      setConversations(conversations.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除对话失败");
    }
  }

  async function handleClearAll() {
    setClearAllOpen(false);
    try {
      await api.deleteAllConversations();
      setConversations([]);
      setActiveConversationId(null);
      showToast("已清空全部历史对话", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "清空对话失败");
    }
  }

  const ActiveThemeIcon = THEME_OPTIONS.find((o) => o.value === themeMode)?.icon ?? Monitor;

  return (
    <>
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[240px] shrink-0 border-r flex flex-col transition-transform duration-200 ${panelBg} ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Brand Header */}
        <div className="h-14 px-4 border-b border-inherit flex items-center justify-between">
          <Link
            href="/chat"
            onClick={() => setSidebarOpen(false)}
            className="flex items-center gap-2.5 font-semibold tracking-tight text-sm"
          >
            <div className="w-7 h-7 rounded-lg bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <span>NexusRAG</span>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className={`lg:hidden min-w-[48px] min-h-[48px] -mr-2 flex items-center justify-center rounded-xl transition-colors ${hoverItem}`}
            aria-label="关闭侧边栏"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* New Chat Button + Navigation */}
        <div className="p-3 border-b border-inherit space-y-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full px-3 py-2 min-h-[48px] md:min-h-[36px] rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>新建对话</span>
          </button>

          <nav className="space-y-0.5 pt-1">
            {navItems.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setSidebarOpen(false)}
                  className={`w-full px-3 py-2 min-h-[48px] md:min-h-[36px] rounded-lg text-xs flex items-center gap-2.5 transition-colors ${
                    active
                      ? "bg-[#2563EB]/12 text-[#2563EB] font-semibold"
                      : `${subtleText} ${hoverItem}`
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Scrollable Conversations List */}
        <div className="px-3 py-3 flex-1 overflow-y-auto">
          <div className="flex items-center justify-between px-2 mb-1.5">
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
              历史对话
            </div>
            {conversations.length > 0 && (
              <button
                type="button"
                onClick={() => setClearAllOpen(true)}
                className={`p-1 rounded hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors`}
                aria-label="清空全部对话"
                title="清空全部对话"
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {/* M-9：对话搜索（只要有历史对话就显示，避免「更新日志宣称但找不到」的误解） */}
          {conversations.length > 0 && (
            <div className="relative mb-1.5">
              <Search className={`w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 ${subtleText}`} />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="搜索对话..."
                className={`w-full pl-7 pr-2 py-1.5 rounded-lg text-xs bg-transparent border focus:outline-none focus:border-[#2563EB] ${
                  darkMode ? "border-slate-800" : "border-slate-200"
                }`}
              />
            </div>
          )}
          <div className="space-y-0.5">
            {filteredConversations.length === 0 ? (
              <p className={`px-2 text-xs py-2 ${subtleText}`}>
                {searchText ? "没有匹配的对话" : "暂无历史对话"}
              </p>
            ) : (
              filteredConversations.map((conv) => {
                const active = activeConversationId === conv.id && pathname === "/chat";
                const isEditing = editingId === conv.id;
                if (isEditing) {
                  return (
                    <div
                      key={conv.id}
                      className={`w-full px-2 py-1.5 rounded-lg text-xs flex items-center gap-1 ${
                        darkMode ? "bg-slate-800" : "bg-slate-100"
                      }`}
                    >
                      <input
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveRename(conv.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="flex-1 min-w-0 bg-transparent outline-none px-1 py-0.5 text-xs border-b border-[#2563EB]"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveRename(conv.id)}
                        className="p-1 rounded hover:bg-slate-500/20 text-[#059669]"
                        aria-label="保存标题"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1 rounded hover:bg-slate-500/20 text-slate-400"
                        aria-label="取消重命名"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }
                return (
                  <div
                    key={conv.id}
                    className={`group w-full rounded-lg text-xs flex items-center transition-colors ${
                      active
                        ? "bg-[#2563EB]/12 text-[#2563EB] font-medium"
                        : hoverItem
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectConversation(conv.id)}
                      className="flex-1 min-w-0 text-left px-2.5 py-2 flex items-center gap-2"
                    >
                      {conv.pinned ? (
                        <Pin className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" />
                      ) : (
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      )}
                      <span className="truncate">{conv.title || `对话 #${conv.id}`}</span>
                      {conv.pinned && (
                        <span className="shrink-0 px-1 py-0.5 rounded text-[9px] font-semibold bg-[#2563EB]/15 text-[#2563EB]">
                          置顶
                        </span>
                      )}
                    </button>
                    <div className="flex items-center pr-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTogglePin(conv.id, !conv.pinned);
                        }}
                        className="p-1 rounded hover:bg-slate-500/20 text-slate-400 hover:text-[#2563EB]"
                        aria-label={conv.pinned ? "取消置顶" : "置顶对话"}
                        title={conv.pinned ? "取消置顶" : "置顶"}
                      >
                        {conv.pinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(conv.id);
                          setEditingTitle(conv.title || "");
                        }}
                        className="p-1 rounded hover:bg-slate-500/20 text-slate-400 hover:text-slate-200"
                        aria-label="重命名对话"
                        title="重命名"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget({ id: conv.id, title: conv.title || `对话 #${conv.id}` });
                        }}
                        className="p-1 rounded hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626]"
                        aria-label="删除对话"
                        title="删除"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Compact User & Theme Footer */}
        <div className="px-3 py-2.5 border-t border-inherit flex items-center justify-between gap-2 text-xs">
          <Link
            href="/settings"
            onClick={() => setSidebarOpen(false)}
            className="flex items-center gap-2 min-w-0 rounded-lg px-1 py-1 -ml-1 hover:bg-slate-500/10 transition-colors"
            title="个人中心"
          >
            <div className="w-6 h-6 rounded-full bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center text-[11px] font-semibold shrink-0">
              {(username?.[0] || "U").toUpperCase()}
            </div>
            <span className="truncate font-medium">{username || "未登录"}</span>
          </Link>
          <div className="flex items-center gap-0.5 shrink-0 relative">
            <button
              onClick={() => setThemeMenuOpen((v) => !v)}
              className={`min-w-[48px] min-h-[48px] lg:min-w-[36px] lg:min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${hoverItem}`}
              aria-label="主题设置"
              title={`主题：${THEME_OPTIONS.find((o) => o.value === themeMode)?.label ?? "跟随系统"}`}
            >
              <ActiveThemeIcon className="w-4 h-4" />
            </button>
            {username && (
              <button
                onClick={handleLogout}
                className={`min-w-[48px] min-h-[48px] lg:min-w-[36px] lg:min-h-[36px] rounded-xl flex items-center justify-center text-slate-400 hover:text-[#DC2626] transition-colors ${hoverItem}`}
                aria-label="退出登录"
                title="退出登录"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
            {themeMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setThemeMenuOpen(false)} />
                <div
                  className={`absolute bottom-10 right-0 z-50 w-32 rounded-xl border shadow-lg p-1 space-y-0.5 ${
                    darkMode ? "bg-[#1E293B] border-slate-700" : "bg-white border-slate-200"
                  }`}
                >
                  {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setThemeMode(value);
                        setThemeMenuOpen(false);
                      }}
                      className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 transition-colors ${
                        themeMode === value
                          ? "bg-[#2563EB]/12 text-[#2563EB] font-medium"
                          : `${subtleText} hover:bg-slate-500/10`
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Secondary nav（个人中心 / 帮助 / 管理控制台） */}
        <div className="px-3 pb-3 pt-1 border-t border-inherit space-y-0.5">
          {secondaryNav.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setSidebarOpen(false)}
                className={`w-full px-3 py-2 min-h-[48px] md:min-h-[36px] rounded-lg text-xs flex items-center gap-2.5 transition-colors ${
                  active
                    ? "bg-[#2563EB]/12 text-[#2563EB] font-semibold"
                    : `${subtleText} ${hoverItem}`
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </aside>

      {/* B-12：自定义确认框替代原生 confirm */}
      <ConfirmDialog
        open={deleteTarget != null}
        title="删除对话"
        description={`确定要删除对话「${deleteTarget?.title ?? ""}」吗？删除后不可恢复。`}
        confirmLabel="删除"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
      <ConfirmDialog
        open={clearAllOpen}
        title="清空全部历史对话"
        description={`将删除全部 ${conversations.length} 条对话及其消息记录，此操作不可恢复。`}
        confirmLabel="全部清空"
        danger
        requireText="清空"
        onConfirm={handleClearAll}
        onCancel={() => setClearAllOpen(false)}
      />
    </>
  );
}
