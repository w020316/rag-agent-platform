import { create } from "zustand";
import { api, Conversation, KnowledgeBase } from "../lib/api";

interface WorkspaceState {
  username: string | null;
  darkMode: boolean;
  sidebarOpen: boolean;

  conversations: Conversation[];
  activeConversationId: number | null;

  knowledgeBases: KnowledgeBase[];
  selectedKbId: number | null;

  streaming: boolean;
  toastMessage: string | null;

  setUsername: (username: string | null) => void;
  setDarkMode: (darkMode: boolean) => void;
  toggleDarkMode: () => void;
  setSidebarOpen: (open: boolean) => void;
  showToast: (message: string) => void;
  clearToast: () => void;

  setConversations: (conversations: Conversation[]) => void;
  setActiveConversationId: (id: number | null) => void;
  loadConversations: () => Promise<void>;

  setKnowledgeBases: (kbs: KnowledgeBase[]) => void;
  setSelectedKbId: (id: number | null) => void;
  loadKnowledgeBases: () => Promise<void>;

  setStreaming: (streaming: boolean) => void;
  logout: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  username: null,
  darkMode: true,
  sidebarOpen: false,

  conversations: [],
  activeConversationId: null,

  knowledgeBases: [],
  selectedKbId: null,

  streaming: false,
  toastMessage: null,

  setUsername: (username) => set({ username }),
  setDarkMode: (darkMode) => set({ darkMode }),
  toggleDarkMode: () => set((state) => ({ darkMode: !state.darkMode })),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  showToast: (message) => {
    set({ toastMessage: message });
    if (typeof window !== "undefined") {
      setTimeout(() => {
        if (get().toastMessage === message) {
          set({ toastMessage: null });
        }
      }, 3500);
    }
  },
  clearToast: () => set({ toastMessage: null }),

  setConversations: (conversations) => set({ conversations }),
  setActiveConversationId: (activeConversationId) => set({ activeConversationId }),
  loadConversations: async () => {
    try {
      const list = await api.listConversations();
      set({ conversations: list });
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : "加载对话列表失败");
    }
  },

  setKnowledgeBases: (knowledgeBases) => set({ knowledgeBases }),
  setSelectedKbId: (selectedKbId) => set({ selectedKbId }),
  loadKnowledgeBases: async () => {
    try {
      const list = await api.listKbs();
      const currentSelected = get().selectedKbId;
      set({
        knowledgeBases: list,
        selectedKbId:
          currentSelected && list.some((kb) => kb.id === currentSelected)
            ? currentSelected
            : list.length > 0
            ? list[0].id
            : null,
      });
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : "加载知识库列表失败");
    }
  },

  setStreaming: (streaming) => set({ streaming }),
  logout: () => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("nexusrag_token");
      localStorage.removeItem("nexusrag_user");
    }
    set({
      username: null,
      conversations: [],
      activeConversationId: null,
      knowledgeBases: [],
      selectedKbId: null,
      streaming: false,
    });
  },
}));
