import { create } from "zustand";
import { api, invalidateApiCache, Conversation, KnowledgeBase } from "../lib/api";
import type { Language } from "../lib/i18n";

/** 主题三态（B-6 / M-13）：light / dark / system（跟随系统） */
export type ThemeMode = "light" | "dark" | "system";

export type ToastType = "error" | "success" | "info";

interface ToastState {
  message: string;
  type: ToastType;
}

interface WorkspaceState {
  username: string | null;
  /** 个人资料展示字段（侧边栏头像/昵称，来自 /api/auth/me 并随保存同步） */
  nickname: string | null;
  avatar: string | null;
  /** 用户角色：user / admin（管理员控制台入口用） */
  role: string | null;
  /** 租户内角色：OWNER / ADMIN / MEMBER / VIEWER（只读成员前端只读模式用） */
  tenantRole: string | null;
  themeMode: ThemeMode;
  /** 兼容旧代码：由 themeMode 解析出的布尔值 */
  darkMode: boolean;
  language: Language;
  sidebarOpen: boolean;

  conversations: Conversation[];
  conversationsLoading: boolean;
  conversationsLoaded: boolean;
  conversationsError: string | null;
  conversationsLastLoadedAt: number;
  activeConversationId: number | null;

  knowledgeBases: KnowledgeBase[];
  knowledgeBasesLoading: boolean;
  knowledgeBasesLoaded: boolean;
  /** 知识库列表加载失败原因（null 表示成功）：非空时前端必须展示错误态与重试，不得当作空列表 */
  knowledgeBasesError: string | null;
  knowledgeBasesLastLoadedAt: number;
  selectedKbId: number | null;

  streaming: boolean;
  toast: ToastState | null;

  setUsername: (username: string | null) => void;
  setProfileDisplay: (data: { nickname?: string | null; avatar?: string | null }) => void;
  setRole: (role: string | null) => void;
  setTenantRole: (tenantRole: string | null) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setLanguage: (language: Language) => void;
  /** 兼容旧代码：切换明暗两态 */
  toggleDarkMode: () => void;
  setSidebarOpen: (open: boolean) => void;
  showToast: (message: string, type?: ToastType) => void;
  clearToast: () => void;

  setConversations: (conversations: Conversation[]) => void;
  /** 新建/更新会话后乐观插入到列表顶部（去重），不触发 active 变更；与在途列表请求做版本保护 */
  upsertConversation: (conversation: Conversation) => void;
  patchConversationKb: (id: number, kbId: number | null) => void;
  setActiveConversationId: (id: number | null) => void;
  loadConversations: (force?: boolean) => Promise<void>;

  setKnowledgeBases: (kbs: KnowledgeBase[]) => void;
  setSelectedKbId: (id: number | null) => void;
  loadKnowledgeBases: (force?: boolean) => Promise<void>;

  setStreaming: (streaming: boolean) => void;
  /** 登出：先同步清理本地凭证，再等待后端清除 Cookie，避免跳转与登录态探测竞态 */
  logout: () => Promise<void>;
}

export function resolveDark(themeMode: ThemeMode): boolean {
  if (themeMode === "system") {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return themeMode === "dark";
}

export function loadStoredTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  const stored = localStorage.getItem("nexusrag_theme");
  if (stored === "light" || stored === "dark" || stored === "system") {
    return stored;
  }
  // 兼容旧版两态持久化
  const legacy = localStorage.getItem("nexusrag_dark");
  if (legacy === "true") return "dark";
  if (legacy === "false") return "light";
  return "system";
}

export function loadStoredLanguage(): Language {
  if (typeof window === "undefined") return "zh";
  return localStorage.getItem("nexusrag_lang") === "en" ? "en" : "zh";
}

export const AVATAR_EMOJI: Record<string, string> = {
  robot: "🤖",
  cat: "🐱",
  fox: "🦊",
  panda: "🐼",
  owl: "🦉",
  rocket: "🚀",
  leaf: "🌿",
  star: "⭐",
};

let conversationsInFlight: Promise<void> | null = null;
let conversationsForceInFlight: Promise<void> | null = null;
let conversationsRequestSeq = 0;
let conversationsAppliedSeq = 0;
/** 本地会话结构变更版本：在途请求期间若发生过新建/本地增删，响应不得直接覆盖掉新会话 */
let conversationsLocalVersion = 0;
let knowledgeBasesInFlight: Promise<void> | null = null;
const META_TTL_MS = 20_000;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  username: null,
  nickname: null,
  avatar: null,
  role: null,
  tenantRole: null,
  themeMode: "system",
  darkMode: true,
  language: "zh",
  sidebarOpen: false,

  conversations: [],
  conversationsLoading: false,
  conversationsLoaded: false,
  conversationsError: null,
  conversationsLastLoadedAt: 0,
  activeConversationId: null,

  knowledgeBases: [],
  knowledgeBasesLoading: false,
  knowledgeBasesLoaded: false,
  knowledgeBasesError: null,
  knowledgeBasesLastLoadedAt: 0,
  selectedKbId: null,

  streaming: false,
  toast: null,

  setUsername: (username) => set({ username }),
  setProfileDisplay: ({ nickname, avatar }) =>
    set((state) => ({
      nickname: nickname === undefined ? state.nickname : nickname,
      avatar: avatar === undefined ? state.avatar : avatar,
    })),
  setRole: (role) => set({ role }),
  setTenantRole: (tenantRole) => set({ tenantRole }),
  setThemeMode: (themeMode) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("nexusrag_theme", themeMode);
    }
    set({ themeMode, darkMode: resolveDark(themeMode) });
  },
  setLanguage: (language) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("nexusrag_lang", language);
    }
    set({ language });
  },
  toggleDarkMode: () => {
    const next = get().darkMode ? "light" : "dark";
    get().setThemeMode(next);
  },
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  showToast: (message, type = "error") => {
    set({ toast: { message, type } });
    if (typeof window !== "undefined") {
      setTimeout(() => {
        const current = get().toast;
        if (current && current.message === message) {
          set({ toast: null });
        }
      }, 3500);
    }
  },
  clearToast: () => set({ toast: null }),

  setConversations: (conversations) => {
    conversationsLocalVersion += 1;
    set({ conversations });
  },
  upsertConversation: (conversation) => {
    if (!conversation || conversation.id == null) return;
    conversationsLocalVersion += 1;
    set((state) => {
      const rest = state.conversations.filter((c) => c.id !== conversation.id);
      return { conversations: [conversation, ...rest] };
    });
  },
  patchConversationKb: (id, kbId) =>
    set((state) => ({
      conversations: state.conversations.map((c) => (c.id === id ? { ...c, kbId } : c)),
    })),
  setActiveConversationId: (activeConversationId) => {
    set({ activeConversationId });
    // 刷新后恢复上次会话（B-2 相关：避免历史点击状态丢失）
    if (typeof window !== "undefined") {
      if (activeConversationId != null) {
        localStorage.setItem("nexusrag_last_conversation", String(activeConversationId));
      } else {
        localStorage.removeItem("nexusrag_last_conversation");
      }
    }
  },
  loadConversations: (force = false) => {
    if (typeof window !== "undefined" && !get().username && !localStorage.getItem("nexusrag_user")) {
      return Promise.resolve();
    }
    if (!force && get().conversationsLoaded && Date.now() - get().conversationsLastLoadedAt < META_TTL_MS) {
      return Promise.resolve();
    }
    if (conversationsInFlight) {
      if (!force) return conversationsInFlight;
      // force=true 不复用旧快照的在途 Promise：等待其结束后重新拉取（合并排队，避免重复并发）
      if (conversationsForceInFlight) return conversationsForceInFlight;
      const run = async () => {
        try {
          await conversationsInFlight;
        } catch {
          // 旧请求失败不阻塞强制刷新
        }
        await get().loadConversations(true);
      };
      const task = run();
      conversationsForceInFlight = task;
      void task.finally(() => {
        if (conversationsForceInFlight === task) conversationsForceInFlight = null;
      });
      return task;
    }
    if (force) invalidateApiCache("/api/conversations");
    const requestId = ++conversationsRequestSeq;
    const localVersionAtStart = conversationsLocalVersion;
    set({ conversationsLoading: true, conversationsError: null });
    const promise = api
      .listConversations()
      .then((list) => {
        // 最新请求优先：迟到的旧响应不覆盖已写入的新数据；已登出时不回填
        if (requestId < conversationsAppliedSeq) return;
        if (typeof window !== "undefined" && !get().username && !localStorage.getItem("nexusrag_user")) return;
        conversationsAppliedSeq = requestId;
        const serverList = Array.isArray(list) ? list : [];
        set((state) => {
          const serverIds = new Set(serverList.map((c) => c.id));
          // 请求发起后本地新增（如刚创建并乐观插入的会话）在快照中尚未包含时保留在列表顶部
          const preservedLocal =
            localVersionAtStart !== conversationsLocalVersion
              ? state.conversations.filter((c) => !serverIds.has(c.id))
              : [];
          return {
            conversations: [...preservedLocal, ...serverList],
            conversationsLoading: false,
            conversationsLoaded: true,
            conversationsError: null,
            conversationsLastLoadedAt: Date.now(),
          };
        });
      })
      .catch((err) => {
        if (requestId < conversationsAppliedSeq) return;
        const message = err instanceof Error && err.message ? err.message : "加载对话列表失败";
        set({ conversationsLoading: false, conversationsError: message });
        get().showToast(message);
      })
      .finally(() => {
        if (conversationsInFlight === promise) conversationsInFlight = null;
      });
    conversationsInFlight = promise;
    return promise;
  },

  setKnowledgeBases: (knowledgeBases) => set({ knowledgeBases }),
  setSelectedKbId: (selectedKbId) => set({ selectedKbId }),
  loadKnowledgeBases: (force = false) => {
    if (typeof window !== "undefined" && !get().username && !localStorage.getItem("nexusrag_user")) {
      return Promise.resolve();
    }
    if (!force && get().knowledgeBasesLoaded && Date.now() - get().knowledgeBasesLastLoadedAt < META_TTL_MS) {
      return Promise.resolve();
    }
    if (knowledgeBasesInFlight) return knowledgeBasesInFlight;
    if (force) invalidateApiCache("/api/kb");
    set({ knowledgeBasesLoading: true, knowledgeBasesError: null });
    knowledgeBasesInFlight = api
      .listKbs()
      .then((rawList) => {
        const list = Array.isArray(rawList) ? rawList : [];
        const currentSelected = get().selectedKbId;
        set({
          knowledgeBases: list,
          knowledgeBasesLoading: false,
          knowledgeBasesLoaded: true,
          knowledgeBasesError: null,
          knowledgeBasesLastLoadedAt: Date.now(),
          selectedKbId:
            currentSelected && list.some((kb) => kb.id === currentSelected)
              ? currentSelected
              : currentSelected != null
                ? null
                : list.length > 0
                  ? list[0].id
                  : null,
        });
      })
      .catch((err) => {
        const message = err instanceof Error && err.message ? err.message : "加载知识库列表失败";
        set({
          knowledgeBasesLoading: false,
          knowledgeBasesLoaded: true,
          knowledgeBasesError: message,
        });
        get().showToast(message);
      })
      .finally(() => {
        knowledgeBasesInFlight = null;
      });
    return knowledgeBasesInFlight;
  },

  setStreaming: (streaming) => set({ streaming }),
  logout: async () => {
    conversationsLocalVersion += 1;
    conversationsAppliedSeq = conversationsRequestSeq;
    // 先同步清理本地凭证：登录页会读取这些键判断是否已登录，必须先于路由跳转完成
    if (typeof window !== "undefined") {
      localStorage.removeItem("nexusrag_token");
      localStorage.removeItem("nexusrag_user");
      localStorage.removeItem("nexusrag_auth_mode");
      localStorage.removeItem("nexusrag_last_conversation");
    }
    invalidateApiCache();
    set({
      username: null,
      role: null,
      tenantRole: null,
      conversations: [],
      conversationsLoading: false,
      conversationsLoaded: false,
      conversationsError: null,
      conversationsLastLoadedAt: 0,
      activeConversationId: null,
      knowledgeBases: [],
      knowledgeBasesLoading: false,
      knowledgeBasesLoaded: false,
      knowledgeBasesError: null,
      knowledgeBasesLastLoadedAt: 0,
      selectedKbId: null,
      streaming: false,
    });
    // 再等待后端清除 httpOnly Cookie，避免登录页 /me 探测到旧登录态后跳回工作台
    await api.logout();
  },
}));
