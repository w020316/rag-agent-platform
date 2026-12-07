"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Bug,
  Check,
  LogOut,
  MessageSquare,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();

  const {
    username,
    darkMode,
    sidebarOpen,
    conversations,
    activeConversationId,
    setSidebarOpen,
    setConversations,
    setActiveConversationId,
    toggleDarkMode,
    showToast,
    logout,
  } = useWorkspaceStore();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const panelBg = darkMode
    ? "bg-[#111827] border-slate-800/80 text-slate-100"
    : "bg-white border-slate-200/80 text-slate-900";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const hoverItem = darkMode ? "hover:bg-slate-800/70" : "hover:bg-slate-100/80";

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

  function handleLogout() {
    logout();
    router.replace("/login");
  }

  const navItems = [
    { href: "/chat", label: "智能问答", icon: MessageSquare },
    { href: "/kb", label: "知识库管理", icon: BookOpen },
    { href: "/debug", label: "检索调试", icon: Bug },
    { href: "/tools", label: "MCP 工具", icon: Wrench },
  ];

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

  async function handleDeleteConversation(id: number, title: string) {
    if (!window.confirm(`确定要删除对话「${title || `对话 #${id}`}」吗？`)) return;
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
          <div className={`px-2 mb-1.5 text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
            历史对话
          </div>
          <div className="space-y-0.5">
            {conversations.length === 0 ? (
              <p className={`px-2 text-xs py-2 ${subtleText}`}>
                暂无历史对话
              </p>
            ) : (
              conversations.map((conv) => {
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
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      <span className="truncate">{conv.title || `对话 #${conv.id}`}</span>
                    </button>
                    <div className="flex items-center pr-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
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
                          handleDeleteConversation(conv.id, conv.title);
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
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-full bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center text-[11px] font-semibold shrink-0">
              {(username?.[0] || "U").toUpperCase()}
            </div>
            <span className="truncate font-medium">{username || "未登录"}</span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={toggleDarkMode}
              className={`min-w-[48px] min-h-[48px] lg:min-w-[36px] lg:min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${hoverItem}`}
              aria-label="切换主题"
              title="切换主题"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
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
          </div>
        </div>
      </aside>
    </>
  );
}
