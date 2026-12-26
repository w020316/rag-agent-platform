"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Bug,
  Check,
  CircleHelp,
  Eraser,
  Folder,
  FolderInput,
  FolderPlus,
  Inbox,
  Keyboard,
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
import { api, Conversation, ConversationFolder, MessageSearchHit } from "../lib/api";
import { t } from "../lib/i18n";
import { ConfirmDialog } from "./ConfirmDialog";
import { useWorkspaceStore, AVATAR_EMOJI, type ThemeMode } from "../stores/useWorkspaceStore";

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
    nickname,
    avatar,
    role,
    darkMode,
    sidebarOpen,
    conversations,
    conversationsLoading,
    conversationsLoaded,
    activeConversationId,
    setSidebarOpen,
    setConversations,
    setActiveConversationId,
    setSelectedKbId,
    themeMode,
    setThemeMode,
    language,
    setLanguage,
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

  // 文件夹 / 标签 / 消息搜索
  const [folders, setFolders] = useState<ConversationFolder[]>([]);
  const [activeFolder, setActiveFolder] = useState<"all" | "none" | number>("all");
  const [folderFormOpen, setFolderFormOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState<number | null>(null);
  const [renamingFolderName, setRenamingFolderName] = useState("");
  const [folderDeleteTarget, setFolderDeleteTarget] = useState<ConversationFolder | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteTraces, setDeleteTraces] = useState(false);
  const [clearTraces, setClearTraces] = useState(false);
  const conversationsError = useWorkspaceStore((s) => s.conversationsError);
  const loadConversations = useWorkspaceStore((s) => s.loadConversations);
  const [organizeTarget, setOrganizeTarget] = useState<Conversation | null>(null);
  const [organizeFolder, setOrganizeFolder] = useState<number | null>(null);
  const [organizeTag, setOrganizeTag] = useState("");
  const [organizeSaving, setOrganizeSaving] = useState(false);
  const [organizeError, setOrganizeError] = useState("");
  const [hits, setHits] = useState<MessageSearchHit[]>([]);
  const [searchingHits, setSearchingHits] = useState(false);
  const searchSeqRef = useRef(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const panelBg = darkMode
    ? "bg-[#111827] border-slate-800/80 text-slate-100"
    : "bg-white border-slate-200/80 text-slate-900";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const hoverItem = darkMode ? "hover:bg-slate-800/70" : "hover:bg-slate-100/80";

  // M-9：对话搜索（标题过滤 + 文件夹筛选）
  const filteredConversations = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return conversations.filter((c) => {
      const folderMatch =
        activeFolder === "all" ||
        (activeFolder === "none" && c.folderId == null) ||
        c.folderId === activeFolder;
      const keywordMatch =
        !keyword ||
        (c.title || "").toLowerCase().includes(keyword) ||
        String(c.id).includes(keyword);
      return folderMatch && keywordMatch;
    });
  }, [conversations, searchText, activeFolder]);

  // 文件夹列表
  useEffect(() => {
    if (!username) return;
    api.listFolders().then((list) => setFolders(Array.isArray(list) ? list : [])).catch(() => {});
  }, [username]);

  // P1-7：主题弹层点击外部关闭。侧边栏抽屉带 transform，内部 fixed inset-0 遮罩
  // 在移动端会被限制在抽屉内，点击抽屉外区域无法关闭；改用 document 级监听兜底。
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!themeMenuOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [themeMenuOpen]);

  // 视口跨越 lg 断点时重置抽屉状态，并用内联 transform 固定移动端开合，避免桌面→移动端缩放后残留 -280px 偏移
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => {
      setIsDesktopViewport(mq.matches);
      if (mq.matches) setSidebarOpen(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [setSidebarOpen]);

  // 消息内容级搜索（防抖 + 请求序号防竞态，加载态与结果严格互斥）
  useEffect(() => {
    const q = searchText.trim();
    const seq = ++searchSeqRef.current;
    if (q.length < 2) {
      setHits([]);
      setSearchingHits(false);
      return;
    }
    setHits([]);
    setSearchingHits(true);
    const timer = setTimeout(async () => {
      try {
        const list = await api.searchMessages(q);
        if (seq !== searchSeqRef.current) return;
        setHits(Array.isArray(list) ? list : []);
      } catch {
        if (seq !== searchSeqRef.current) return;
        setHits([]);
      } finally {
        if (seq === searchSeqRef.current) setSearchingHits(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [searchText]);

  // 键盘快捷键：Ctrl/Cmd+K 搜索、Ctrl/Cmd+J 新建对话、Shift+? 快捷键说明
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        handleNewChat();
        return;
      }
      if (!typing && e.shiftKey && e.key === "?") {
        e.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // P1-9：快捷键说明与整理会话弹窗支持 Esc 关闭
  useEffect(() => {
    if (!shortcutsOpen && !organizeTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShortcutsOpen(false);
        setOrganizeTarget(null);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shortcutsOpen, organizeTarget]);

  async function handleCreateFolder(e?: React.FormEvent) {
    e?.preventDefault();
    const name = folderName.trim();
    if (!name) {
      showToast("请输入文件夹名称", "error");
      return;
    }
    if (name.length > 64 || /[<>]/.test(name)) {
      showToast("文件夹名称最长 64 个字符，且不能包含 < 或 >", "error");
      return;
    }
    try {
      const folder = await api.createFolder(name);
      setFolders((prev) => [...prev, { ...folder, conversationCount: 0 }]);
      setFolderName("");
      setFolderFormOpen(false);
      setActiveFolder(folder.id);
      showToast(`文件夹「${name}」已创建`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "创建文件夹失败");
    }
  }

  function startRenameFolder(folder: ConversationFolder) {
    setRenamingFolderId(folder.id);
    setRenamingFolderName(folder.name);
  }

  async function handleRenameFolder(e?: React.FormEvent) {
    e?.preventDefault();
    if (renamingFolderId == null) return;
    const name = renamingFolderName.trim();
    if (!name) {
      showToast("请输入文件夹名称", "error");
      return;
    }
    if (name.length > 64 || /[<>]/.test(name)) {
      showToast("文件夹名称最长 64 个字符，且不能包含 < 或 >", "error");
      return;
    }
    try {
      const updated = await api.renameFolder(renamingFolderId, name);
      setFolders((prev) =>
        prev.map((f) => (f.id === renamingFolderId ? { ...f, name: updated?.name || name } : f))
      );
      setRenamingFolderId(null);
      setRenamingFolderName("");
      showToast(`文件夹已重命名为「${updated?.name || name}」`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重命名文件夹失败");
    }
  }

  async function handleDeleteFolder(folder: ConversationFolder) {
    try {
      await api.deleteFolder(folder.id);
      setFolders((prev) => prev.filter((f) => f.id !== folder.id));
      if (activeFolder === folder.id) setActiveFolder("all");
      setConversations(conversations.map((c) => (c.folderId === folder.id ? { ...c, folderId: null } : c)));
      showToast(`文件夹「${folder.name}」已删除，其中的会话已移出`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除文件夹失败");
    }
  }

  function openOrganize(conv: Conversation) {
    setOrganizeTarget(conv);
    setOrganizeFolder(conv.folderId ?? null);
    setOrganizeTag(conv.tag ?? "");
    setOrganizeError("");
    setOrganizeSaving(false);
  }

  async function handleSaveOrganize() {
    if (!organizeTarget || organizeSaving) return;
    const trimmedTag = organizeTag.trim();
    if (trimmedTag.length > 16) {
      setOrganizeError(`标签最多 16 个字符（当前 ${trimmedTag.length} 个），请缩短后保存`);
      return;
    }
    setOrganizeError("");
    setOrganizeSaving(true);
    const target = organizeTarget;
    const nextTag = trimmedTag || null;
    try {
      // 并行提交文件夹与标签，缩短保存等待时间
      await Promise.all([
        api.moveConversationToFolder(target.id, organizeFolder),
        api.setConversationTag(target.id, nextTag),
      ]);
      setConversations(
        conversations.map((c) =>
          c.id === target.id ? { ...c, folderId: organizeFolder, tag: nextTag } : c
        )
      );
      // 同步刷新文件夹计数，避免移动后标签提示仍显示旧数量（B-11）
      try {
        const latest = await api.listFolders();
        setFolders(Array.isArray(latest) ? latest : []);
      } catch {
        // 计数刷新失败不影响整理结果
      }
      setOrganizeSaving(false);
      setOrganizeTarget(null);
      showToast("会话整理已保存", "success");
    } catch (err) {
      setOrganizeSaving(false);
      const message = err instanceof Error ? err.message : "保存失败";
      setOrganizeError(message);
    }
  }

  function handleNewChat() {
    setActiveConversationId(null);
    setSidebarOpen(false);
    searchInputRef.current?.blur();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (pathname !== "/chat") {
      router.push("/chat");
    }
  }

  function handleSelectConversation(id: number) {
    // P0-1：切换会话时同步该会话绑定的知识库，避免选择器与实际检索口径不一致
    const target = conversations.find((c) => c.id === id);
    if (target) {
      setSelectedKbId(target.kbId ?? null);
    }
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
      // 必须等待 Cookie 清除完成再跳转，但设置兜底超时，服务端异常时也能离开工作台
      await Promise.race([
        logout(),
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch {
      // 服务端登出失败也继续跳转，本地凭证已同步清理
    } finally {
      router.replace("/login");
      setLoggingOut(false);
    }
  }

  const navItems = [
    { href: "/chat", label: t(language, "nav.chat"), icon: MessageSquare },
    { href: "/kb", label: t(language, "nav.kb"), icon: BookOpen },
    { href: "/team", label: t(language, "nav.team"), icon: Users },
    { href: "/debug", label: t(language, "nav.debug"), icon: Bug },
    { href: "/tools", label: t(language, "nav.tools"), icon: Wrench },
  ];
  const secondaryNav = [
    { href: "/settings", label: t(language, "nav.settings"), icon: Settings },
    { href: "/help", label: t(language, "nav.help"), icon: CircleHelp },
  ];
  if (role === "admin") {
    secondaryNav.unshift({ href: "/admin", label: t(language, "nav.admin"), icon: ShieldCheck });
  }

  async function handleSaveRename(id: number) {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      showToast("对话标题不能为空", "error");
      return;
    }
    if (trimmed.length > 128) {
      showToast("对话标题不能超过 128 个字符", "error");
      return;
    }
    try {
      const updated = await api.renameConversation(id, trimmed);
      setConversations(
        conversations.map((c) => (c.id === id ? { ...c, title: updated.title || trimmed } : c))
      );
      showToast("对话已重命名", "success");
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
    if (!deleteTarget || deleting) return;
    const { id } = deleteTarget;
    setDeleting(true);
    try {
      await api.deleteConversation(id, deleteTraces);
      setConversations(conversations.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
      }
      setDeleteTarget(null);
      showToast("对话已删除", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除对话失败");
    } finally {
      setDeleting(false);
    }
  }

  async function handleClearAll() {
    if (deleting) return;
    setDeleting(true);
    try {
      await api.deleteAllConversations(clearTraces);
      setConversations([]);
      setActiveConversationId(null);
      setClearAllOpen(false);
      showToast("已清空全部历史对话", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "清空对话失败");
    } finally {
      setDeleting(false);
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
        className={`fixed lg:sticky lg:top-0 h-[100dvh] overflow-hidden inset-y-0 left-0 z-40 w-[280px] max-w-[85vw] lg:w-[240px] shrink-0 border-r flex flex-col transition-transform duration-200 ${panelBg} ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
        style={
          isDesktopViewport === null
            ? undefined
            : { transform: isDesktopViewport ? "none" : sidebarOpen ? "translateX(0)" : "translateX(-100%)" }
        }
      >
        {/* Brand Header */}
        <div className="h-14 shrink-0 px-4 border-b border-inherit flex items-center justify-between">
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
        <div className="p-3 shrink-0 border-b border-inherit space-y-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full px-3 py-2 min-h-[48px] md:min-h-[36px] rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{t(language, "nav.newChat")}</span>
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
        <div className="px-3 py-3 flex-1 min-h-0 overflow-y-auto">
          <div className="flex items-center justify-between px-2 mb-1.5">
            <div className={`text-[11px] font-medium uppercase tracking-wider ${subtleText}`}>
              {t(language, "nav.history")}            </div>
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
                ref={searchInputRef}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={t(language, "nav.search")}
                className={`w-full pl-7 pr-2 py-1.5 rounded-lg text-xs bg-transparent border focus:outline-none focus:border-[#2563EB] ${
                  darkMode ? "border-slate-800" : "border-slate-200"
                }`}
              />
            </div>
          )}
          {conversationsError && (
            <div role="alert" className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-700 dark:text-amber-300 space-y-1">
              <p>加载失败：{conversationsError}</p>
              <button
                type="button"
                onClick={() => void loadConversations(true)}
                className="text-[#2563EB] hover:underline"
              >
                重试
              </button>
            </div>
          )}
          {/* 文件夹筛选与创建 */}
          {(folders.length > 0 || conversations.length > 0) && (
            <div className="mb-1.5 space-y-1">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveFolder("all")}
                  className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                    activeFolder === "all"
                      ? "bg-[#2563EB] text-white border-[#2563EB]"
                      : `border-slate-300 dark:border-slate-700 ${subtleText}`
                  }`}
                >
                  <Inbox className="w-3 h-3 inline mr-0.5" />
                  全部
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFolder("none")}
                  className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                    activeFolder === "none"
                      ? "bg-[#2563EB] text-white border-[#2563EB]"
                      : `border-slate-300 dark:border-slate-700 ${subtleText}`
                  }`}
                >
                  未分组
                </button>
                {folders.map((f) => (
                  <span key={f.id} className="group/folder inline-flex items-center">
                    <button
                      type="button"
                      onClick={() => setActiveFolder(f.id)}
                      className={`px-1.5 py-0.5 rounded-l text-[10px] border border-r-0 transition-colors ${
                        activeFolder === f.id
                          ? "bg-[#2563EB] text-white border-[#2563EB]"
                          : `border-slate-300 dark:border-slate-700 ${subtleText}`
                      }`}
                      title={`${f.name}（${f.conversationCount} 个会话）`}
                      aria-label={language === "en" ? `${f.name} (${f.conversationCount} conversations)` : `${f.name}（${f.conversationCount} 个会话）`}
                    >
                      <Folder className="w-3 h-3 inline mr-0.5" />
                      {f.name}
                    </button>
                    <span className="inline-flex items-center opacity-0 group-hover/folder:opacity-100 group-focus-within/folder:opacity-100 max-md:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => startRenameFolder(f)}
                        className={`px-1 py-0.5 text-[10px] border border-r-0 border-slate-300 dark:border-slate-700 ${subtleText} hover:text-[#2563EB]`}
                        aria-label={language === "en" ? `Rename folder ${f.name}` : `重命名文件夹 ${f.name}`}
                        title="重命名文件夹"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setFolderDeleteTarget(f)}
                        className={`px-1 py-0.5 rounded-r text-[10px] border border-slate-300 dark:border-slate-700 ${subtleText} hover:text-[#DC2626]`}
                        aria-label={language === "en" ? `Delete folder ${f.name}` : `删除文件夹 ${f.name}`}
                        title="删除文件夹"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setFolderFormOpen((v) => !v)}
                  className={`p-1 rounded border border-slate-300 dark:border-slate-700 ${subtleText} hover:text-[#2563EB]`}
                  aria-label="新建文件夹"
                  title="新建文件夹"
                >
                  <FolderPlus className="w-3 h-3" />
                </button>
              </div>
              {folderFormOpen && (
                <form onSubmit={handleCreateFolder} className="flex items-center gap-1">
                  <input
                    autoFocus
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleCreateFolder();
                      }
                    }}
                    placeholder="文件夹名称（最长 64 字）"
                    maxLength={64}
                    className={`flex-1 min-w-0 px-2 py-1 rounded text-[11px] bg-transparent border focus:outline-none focus:border-[#2563EB] ${
                      darkMode ? "border-slate-700" : "border-slate-300"
                    }`}
                  />
                  <button
                    type="submit"
                    className="px-1.5 py-1 rounded bg-[#2563EB] text-white text-[10px]"
                  >
                    创建
                  </button>
                </form>
              )}
              {renamingFolderId != null && (
                <form onSubmit={handleRenameFolder} className="flex items-center gap-1">
                  <input
                    autoFocus
                    value={renamingFolderName}
                    onChange={(e) => setRenamingFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleRenameFolder();
                      }
                      if (e.key === "Escape") {
                        setRenamingFolderId(null);
                        setRenamingFolderName("");
                      }
                    }}
                    placeholder="新的文件夹名称（最长 64 字）"
                    maxLength={64}
                    className={`flex-1 min-w-0 px-2 py-1 rounded text-[11px] bg-transparent border focus:outline-none focus:border-[#2563EB] ${
                      darkMode ? "border-slate-700" : "border-slate-300"
                    }`}
                  />
                  <button
                    type="submit"
                    className="px-1.5 py-1 rounded bg-[#2563EB] text-white text-[10px]"
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingFolderId(null);
                      setRenamingFolderName("");
                    }}
                    className={`px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] ${subtleText}`}
                  >
                    取消
                  </button>
                </form>
              )}
            </div>
          )}
          <div className="space-y-0.5">
            {conversationsLoading && !conversationsLoaded && conversations.length === 0 ? (
              <div className="space-y-1.5 px-1 py-1" aria-busy="true" aria-label="加载历史对话中">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-8 rounded-lg bg-slate-500/10 animate-pulse" />
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              conversationsError && conversations.length === 0 ? null : searchText && searchingHits ? (
                <div className="space-y-1.5 px-1 py-1" aria-busy="true" aria-label="搜索对话中">
                  <p className={`px-1 text-[10px] ${subtleText}`}>正在搜索对话...</p>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-8 rounded-lg bg-slate-500/10 animate-pulse" />
                  ))}
                </div>
              ) : (
                <p className={`px-2 text-xs py-2 ${subtleText}`}>
                  {searchText
                    ? hits.length > 0
                      ? "标题未匹配，以下为消息内容命中"
                      : t(language, "nav.noMatch")
                    : t(language, "nav.empty")}
                </p>
              )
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
                        maxLength={128}
                        aria-label="对话标题（最长 128 字）"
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
                        : `${hoverItem} ${darkMode ? "text-slate-200" : "text-slate-700"}`
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectConversation(conv.id)}
                      title={conv.title || `对话 #${conv.id}`}
                      className="flex-1 min-w-0 max-w-full text-left px-2.5 py-2 flex items-center gap-2"
                    >
                      {conv.pinned ? (
                        <Pin className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" />
                      ) : (
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      )}
                      <span className="min-w-0 max-w-full flex-1 flex flex-col gap-0.5">
                        <span className="flex items-center gap-1.5 min-w-0 max-w-full">
                          <span className="truncate min-w-0 flex-1">{conv.title || `对话 #${conv.id}`}</span>
                          {conv.pinned && (
                            <span className="shrink-0 px-1 py-0.5 rounded text-[9px] font-semibold bg-[#2563EB]/15 text-[#2563EB]">
                              置顶
                            </span>
                          )}
                        </span>
                        {conv.tag && (
                          <span className="block min-w-0 max-w-full overflow-hidden">
                            <span
                              title={conv.tag}
                              className="inline-block align-top truncate max-w-full px-1 py-0.5 rounded text-[9px] bg-[#059669]/15 text-[#059669]"
                            >
                              {conv.tag}
                            </span>
                          </span>
                        )}
                      </span>
                    </button>
                    <div className="flex items-center pr-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openOrganize(conv);
                        }}
                        className="p-1 rounded hover:bg-slate-500/20 text-slate-400 hover:text-[#2563EB]"
                        aria-label="整理会话（文件夹/标签）"
                        title="整理：文件夹 / 标签"
                      >
                        <FolderInput className="w-3 h-3" />
                      </button>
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
          {/* 消息内容级搜索结果 */}
          {searchText.trim().length >= 2 && (searchingHits || hits.length > 0) && (
            <div className="mt-2 pt-2 border-t border-inherit space-y-1">
              <div className={`text-[10px] uppercase tracking-wider ${subtleText}`} aria-live="polite">
                {searchingHits ? "正在搜索消息内容..." : `消息命中 ${hits.length}`}
              </div>
              {searchingHits && (
                <div className="space-y-1" aria-hidden="true">
                  {[0, 1].map((i) => (
                    <div key={i} className="h-9 rounded-lg bg-slate-500/10 animate-pulse" />
                  ))}
                </div>
              )}
              {!searchingHits && hits.slice(0, 8).map((hit) => (
                <button
                  key={`hit-${hit.messageId}`}
                  type="button"
                  onClick={() => {
                    handleSelectConversation(hit.conversationId);
                    setSearchText("");
                  }}
                  className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors ${hoverItem}`}
                >
                  <div className="truncate text-[11px] font-medium">
                    {hit.title || `对话 #${hit.conversationId}`}
                  </div>
                  <div className={`text-[10px] leading-snug line-clamp-2 ${subtleText}`}>
                    {hit.snippet}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Compact User & Theme Footer */}
        <div className="px-3 py-2.5 shrink-0 border-t border-inherit flex items-center justify-between gap-2 text-xs">
          <Link
            href="/settings"
            onClick={() => setSidebarOpen(false)}
            className="flex items-center gap-2 min-w-0 rounded-lg px-1 py-1 -ml-1 hover:bg-slate-500/10 transition-colors"
            title="个人中心"
          >
            <div className="w-6 h-6 rounded-full bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center text-[11px] font-semibold shrink-0 overflow-hidden">
              {avatar && AVATAR_EMOJI[avatar] ? (
                <span className="text-xs leading-none">{AVATAR_EMOJI[avatar]}</span>
              ) : avatar && /^https?:\/\//.test(avatar) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatar} alt="" className="w-full h-full object-cover" />
              ) : (
                (username?.[0] || "U").toUpperCase()
              )}
            </div>
            <span className="truncate font-medium" title={nickname || username || undefined}>
              {nickname || username || "未登录"}
            </span>
          </Link>
          <div ref={themeMenuRef} className="flex items-center gap-0.5 shrink-0 relative">
            <button
              onClick={() => {
                setThemeMenuOpen(false);
                setShortcutsOpen(true);
              }}
              className={`min-w-[48px] min-h-[48px] lg:min-w-[36px] lg:min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${hoverItem}`}
              aria-label="键盘快捷键"
              title="键盘快捷键（Shift+?）"
            >
              <Keyboard className="w-4 h-4" />
            </button>
            <button
              onClick={() => setThemeMenuOpen((v) => !v)}
              className={`min-w-[48px] min-h-[48px] lg:min-w-[36px] lg:min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${hoverItem}`}
              aria-label={
                language === "en"
                  ? `Current theme: ${themeMode === "light" ? "Light" : themeMode === "dark" ? "Dark" : "System"} — click to switch theme`
                  : `当前主题：${THEME_OPTIONS.find((o) => o.value === themeMode)?.label ?? "跟随系统"}，点击切换主题`
              }
              aria-haspopup="menu"
              aria-expanded={themeMenuOpen}
              title={
                language === "en"
                  ? `Current theme: ${themeMode === "light" ? "Light" : themeMode === "dark" ? "Dark" : "System"} · Click to switch`
                  : `当前主题：${THEME_OPTIONS.find((o) => o.value === themeMode)?.label ?? "跟随系统"} · 点击切换`
              }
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
                  role="menu"
                  aria-label="主题与语言"
                  className={`absolute bottom-10 right-0 z-50 w-32 rounded-xl border shadow-lg p-1 space-y-0.5 ${
                    darkMode ? "bg-[#1E293B] border-slate-700" : "bg-white border-slate-200"
                  }`}
                >
                  {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={themeMode === value}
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
                  <div className="my-1 border-t border-inherit" role="separator" />
                  <div className={`px-2.5 py-1 text-[10px] ${subtleText}`}>{t(language, "nav.language")}</div>
                  <div className="flex items-center gap-1 px-1 pb-1" role="group" aria-label="界面语言">
                    {(["zh", "en"] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        role="menuitemradio"
                        aria-checked={language === lang}
                        onClick={() => {
                          setLanguage(lang);
                          setThemeMenuOpen(false);
                        }}
                        className={`flex-1 px-2 py-1 rounded-lg text-[11px] transition-colors ${
                          language === lang
                            ? "bg-[#2563EB] text-white"
                            : `${subtleText} hover:bg-slate-500/10`
                        }`}
                      >
                        {lang === "zh" ? "中文" : "English"}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Secondary nav（个人中心 / 帮助 / 管理控制台） */}
        <div className="px-3 pb-3 pt-1 shrink-0 border-t border-inherit space-y-0.5">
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

      {/* 会话整理：文件夹与标签 */}
      {organizeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="整理会话"
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${panelBg}`}
          >
            <div className="flex items-center justify-between border-b border-inherit pb-2.5">
              <h3 className="text-sm font-semibold truncate">
                整理会话 · {organizeTarget.title || `对话 #${organizeTarget.id}`}
              </h3>
              <button
                type="button"
                onClick={() => setOrganizeTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭整理会话"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="text-xs space-y-1 block">
              <span className={subtleText}>文件夹</span>
              <select
                value={organizeFolder ?? ""}
                onChange={(e) => setOrganizeFolder(e.target.value ? Number(e.target.value) : null)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              >
                <option value="">未分组</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1 block">
              <span className="flex items-center justify-between">
                <span className={subtleText}>标签（可选，最多 16 字）</span>
                <span className={`text-[10px] tabular-nums ${organizeTag.length >= 16 ? "text-[#D97706]" : subtleText}`}>
                  {organizeTag.length}/16
                </span>
              </span>
              <input
                value={organizeTag}
                maxLength={16}
                disabled={organizeSaving}
                onChange={(e) => {
                  setOrganizeTag(e.target.value);
                  if (organizeError) setOrganizeError("");
                }}
                placeholder="如：报销、入职、产品"
                aria-invalid={organizeTag.trim().length > 16 || !!organizeError}
                className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none ${
                  organizeTag.trim().length > 16 || organizeError
                    ? "border-[#DC2626]"
                    : "border-slate-300 dark:border-slate-700 focus:border-[#2563EB]"
                }`}
              />
              {organizeTag.trim().length > 16 && (
                <span className="block text-[10px] text-[#DC2626]">
                  标签最多 16 个字符（当前 {organizeTag.trim().length} 个）
                </span>
              )}
              {organizeError && (
                <span role="alert" className="block text-[10px] text-[#DC2626]">
                  {organizeError}
                </span>
              )}
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOrganizeTarget(null)}
                disabled={organizeSaving}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveOrganize}
                disabled={organizeSaving}
                aria-busy={organizeSaving}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-60"
              >
                {organizeSaving ? "保存中..." : "保存"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 快捷键说明 */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="键盘快捷键"
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${panelBg}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-inherit pb-2.5">
              <h3 className="text-sm font-semibold">键盘快捷键</h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭快捷键说明"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="text-xs space-y-2">
              <li className="flex items-center justify-between"><span>聚焦会话搜索</span><kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[10px]">Ctrl / ⌘ + K</kbd></li>
              <li className="flex items-center justify-between"><span>新建对话</span><kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[10px]">Ctrl / ⌘ + J</kbd></li>
              <li className="flex items-center justify-between"><span>发送消息</span><kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[10px]">Enter</kbd></li>
              <li className="flex items-center justify-between"><span>输入框换行</span><kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[10px]">Shift + Enter</kbd></li>
              <li className="flex items-center justify-between"><span>快捷键说明</span><kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[10px]">Shift + ?</kbd></li>
            </ul>
          </div>
        </div>
      )}

      {/* B-12：自定义确认框替代原生 confirm */}
      <ConfirmDialog
        open={folderDeleteTarget != null}
        title="删除文件夹"
        description={`确定删除文件夹「${folderDeleteTarget?.name ?? ""}」吗？文件夹内的会话将移出到「未分组」，会话本身不会被删除。`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          const target = folderDeleteTarget;
          setFolderDeleteTarget(null);
          if (target) void handleDeleteFolder(target);
        }}
        onCancel={() => setFolderDeleteTarget(null)}
      />
      <ConfirmDialog
        open={deleteTarget != null}
        title="删除对话"
        description={`确定要删除对话「${deleteTarget?.title ?? ""}」吗？会话消息将一并删除且不可恢复；默认保留关联的链路调试记录（Traces，按保留期自动清理，普通成员仅本人可见）。`}
        confirmLabel="删除"
        danger
        busy={deleting}
        busyLabel="删除中…"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      >
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={deleteTraces}
            onChange={(e) => setDeleteTraces(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>同时删除关联的链路调试记录（Traces）</span>
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={clearAllOpen}
        title="清空全部历史对话"
        description={`将删除全部 ${conversations.length} 条对话及其消息记录，此操作不可恢复。未勾选时关联 Trace 按保留期策略保留。`}
        confirmLabel="全部清空"
        danger
        busy={deleting}
        busyLabel="删除中…"
        requireText="清空"
        onConfirm={handleClearAll}
        onCancel={() => setClearAllOpen(false)}
      >
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={clearTraces}
            onChange={(e) => setClearTraces(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>同时删除关联的链路调试记录（Traces）</span>
        </label>
      </ConfirmDialog>
    </>
  );
}
