const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8080";

export interface KnowledgeBase {
  id: number;
  name: string;
  description: string;
  chunkSize?: number;
  chunkOverlap?: number;
  documentCount?: number;
  createdAt: string;
}

export interface KbDocument {
  id: number;
  kbId: number;
  fileName: string;
  fileType: string;
  status: "PENDING" | "PROCESSING" | "READY" | "FAILED";
  chunkCount: number;
  /** 总切片数：切片完成后回写，用于真实进度百分比（0 表示尚未切片） */
  totalChunks?: number;
  errorMessage?: string;
  createdAt?: string;
}

export interface Citation {
  chunkId: number;
  docId: number;
  /** 文档内分块序号（0 起），展示用（B-8） */
  chunkIndex?: number;
  fileName?: string;
  content: string;
  score: number;
}

export interface ToolCallEvent {
  name: string;
  arguments: string;
  result: string;
}

export interface Conversation {
  id: number;
  title: string;
  kbId: number | null;
  pinned?: boolean;
  /** 分享 token（为空表示未分享） */
  shareToken?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessage {
  id: number;
  conversationId: number;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolCalls?: ToolCallEvent[];
  createdAt: string;
}

export interface SearchDebugChunk {
  chunkId: number;
  docId: number;
  chunkIndex?: number;
  fileName?: string;
  content: string;
  vectorScore?: number;
  fulltextScore?: number;
  rerankScore?: number;
  score?: number;
  /** 是否低于本次生效的相关性阈值（P1-3） */
  belowThreshold?: boolean;
}

export interface SearchDebugResponse {
  chunks: SearchDebugChunk[];
  latencyMs?: number;
  query?: string;
  /** 本次生效的检索参数回显 */
  minScore?: number;
  vectorWeight?: number;
  lexicalWeight?: number;
  hitCount?: number;
  embeddingModel?: string;
  embeddingDimension?: number;
  rerankMode?: "external" | "lexical" | string;
}

export interface DocumentChunk {
  id: number;
  chunkIndex?: number;
  content: string;
  tokenCount?: number;
  metadata?: Record<string, unknown>;
}

export interface RagTrace {
  id: number | string;
  query: string;
  latencyMs: number;
  tokenUsage?: number;
  promptTokens?: number;
  completionTokens?: number;
  chunkIds?: number[];
  createdAt: string;
}

export interface McpTool {
  name: string;
  description: string;
  endpointUrl: string;
  method?: string;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
  /** 是否启用（P2-7）：禁用后 Agent 不再加载/调用 */
  enabled?: boolean;
  createdAt?: string;
}

export interface EvalAnnotation {
  chunkId: number;
  relevant: boolean;
}

export interface RagEval {
  id: number;
  kbId: number | null;
  query: string;
  topK: number;
  annotations?: EvalAnnotation[] | null;
  precisionK?: number | null;
  mrr?: number | null;
  createdAt: string;
}

export interface ApiKeyItem {
  id: number;
  name: string;
  keyPrefix: string;
  revoked: boolean;
  lastUsedAt?: string | null;
  createdAt?: string | null;
}

export interface UserProfile {
  username: string;
  email: string;
  role: string;
  /** 租户内角色：OWNER / ADMIN / MEMBER / VIEWER */
  tenantRole?: string;
  tenantId: number;
}

export interface AuditLogItem {
  id: number;
  tenantId: number;
  actorName: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  detail?: string | null;
  createdAt?: string | null;
}

export interface TrendPoint {
  date: string;
  users: number;
  docs: number;
  conversations: number;
  messages: number;
  traces: number;
}

export interface TenantMember {
  id: number;
  username: string;
  email?: string | null;
  role: string;
  tenantRole: string;
  disabled: boolean;
  createdAt?: string | null;
  lastLoginAt?: string | null;
}

export interface TenantInvite {
  id: number;
  code: string;
  role: string;
  createdAt?: string | null;
  expiresAt?: string | null;
}

/* ------------------------------------------------------------------ */
/* 认证模式（C-14 httpOnly Cookie 优先，localStorage 仅作兼容回退）      */
/* ------------------------------------------------------------------ */

type AuthMode = "cookie" | "header";

let authMode: AuthMode | null = null;

function getLegacyToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("nexusrag_token");
}

function getAuthMode(): AuthMode {
  if (authMode) return authMode;
  if (typeof window === "undefined") return "cookie";
  // 已有本地 token 的老会话继续走 header 通道，保证平滑迁移
  authMode = getLegacyToken() ? "header" : "cookie";
  return authMode;
}

/** 登录/注册后探测 Cookie 通道是否可用（Safari ITP 会拦截跨站 Cookie） */
async function detectAuthMode(): Promise<AuthMode> {
  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, { credentials: "include" });
    if (res.ok) {
      return "cookie";
    }
  } catch {
    // 网络异常时退回 header 模式
  }
  return "header";
}

/** 全局慢请求事件：请求超过 8s 未返回时通知 UI 显示「后端唤醒中」横幅（严重 #5） */
let slowRequestCount = 0;
function noteSlowStart() {
  if (typeof window === "undefined") return null;
  const timer = window.setTimeout(() => {
    slowRequestCount++;
    window.dispatchEvent(new CustomEvent("nexusrag:slow-network", { detail: slowRequestCount }));
  }, 6000);
  return () => {
    window.clearTimeout(timer);
    if (slowRequestCount > 0) {
      slowRequestCount--;
    }
    window.dispatchEvent(new CustomEvent("nexusrag:slow-network-done", { detail: slowRequestCount }));
  };
}

/** 将后端透出的模型错误兜底友好化（严重 #3：双保险，防旧格式类名/裸 JSON 直出） */
export function friendlyModelMessage(msg: string): string {
  if (!msg) return msg;
  // 剥离 Java 类名前缀，如 "回答失败：dev.ai4j.openai4j.OpenAiHttpException: {...}"
  let m = msg;
  if (/[a-z]+\.[A-Za-z0-9.$]*(Exception|Error)/.test(m)) {
    m = m.replace(/[a-z][a-z0-9_.]*\.[A-Za-z0-9.$]*(Exception|Error)\s*[:：]?\s*/g, "");
  }
  const lower = m.toLowerCase();
  if (lower.includes("rpm limit") || lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("429")) {
    return "上游模型服务限流中（请求过于频繁），请稍等约 1 分钟后重试；大文档索引期间更容易触发";
  }
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "模型服务响应超时，请稍后重试";
  }
  return m.trim();
}

async function request<T>(path: string, options: RequestInit = {}, opts: { withAuth?: boolean } = {}): Promise<T> {
  const withAuth = opts.withAuth !== false;
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (withAuth && getAuthMode() === "header") {
    const token = getLegacyToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const doneSlow = noteSlowStart();
  try {
    const res = await fetchWithRetry(`${API_BASE}${path}`, { ...options, headers, credentials: "include" }, 1);
    if (res.status === 401 && typeof window !== "undefined" && withAuth) {
      clearLocalCredentials();
      window.dispatchEvent(new Event("nexusrag:unauthorized"));
    }
    const text = await res.text();
    let json: { code?: number; message?: string; data?: T };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(res.ok ? "响应格式异常" : `服务暂不可用 (${res.status})`);
    }
    if (json.code !== 200) {
      throw new Error(json.message || "请求失败");
    }
    return json.data as T;
  } finally {
    doneSlow?.();
  }
}

function clearLocalCredentials() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("nexusrag_token");
  localStorage.removeItem("nexusrag_user");
  localStorage.removeItem("nexusrag_auth_mode");
  authMode = null;
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retries = 1
): Promise<Response> {
  try {
    const res = await fetch(url, options);
    if ((res.status === 502 || res.status === 503 || res.status === 504) && retries > 0) {
      await new Promise((r) => setTimeout(r, 1500));
      return fetchWithRetry(url, options, retries - 1);
    }
    return res;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    if (retries > 0) {
      await new Promise((r) => setTimeout(r, 1500));
      return fetchWithRetry(url, options, retries - 1);
    }
    throw new Error("网络请求失败，后端服务可能正在冷启动唤醒中，请稍后重试");
  }
}

export const api = {
  /** 登录并探测 Cookie 通道；Cookie 可用时不落地 token（C-14） */
  login: async (username: string, password: string) => {
    const res = await request<{ token: string; username: string; tenantId?: number }>(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify({ username, password }) },
      { withAuth: false }
    );
    authMode = await detectAuthMode();
    if (typeof window !== "undefined") {
      localStorage.setItem("nexusrag_user", res.username);
      localStorage.setItem("nexusrag_auth_mode", authMode);
      if (authMode === "header") {
        localStorage.setItem("nexusrag_token", res.token);
      }
    }
    return res;
  },

  register: async (username: string, password: string, inviteCode?: string) => {
    const res = await request<{ token: string; username: string; tenantId?: number }>(
      "/api/auth/register",
      { method: "POST", body: JSON.stringify({ username, password, inviteCode }) },
      { withAuth: false }
    );
    authMode = await detectAuthMode();
    if (typeof window !== "undefined") {
      localStorage.setItem("nexusrag_user", res.username);
      localStorage.setItem("nexusrag_auth_mode", authMode);
      if (authMode === "header") {
        localStorage.setItem("nexusrag_token", res.token);
      }
    }
    return res;
  },

  logout: async () => {
    try {
      await request<void>("/api/auth/logout", { method: "POST" }, { withAuth: false });
    } catch {
      // 尽力清除 Cookie，失败不阻塞登出
    }
    clearLocalCredentials();
  },

  me: () => request<UserProfile>("/api/auth/me"),

  changePassword: (oldPassword: string, newPassword: string) =>
    request<void>("/api/auth/password", {
      method: "PUT",
      body: JSON.stringify({ oldPassword, newPassword }),
    }),

  updateProfile: (email: string) =>
    request<{ username: string; email: string }>("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify({ email }),
    }),

  deleteAccount: () => request<void>("/api/auth/account", { method: "DELETE" }),

  /* ---------------- 管理员控制台（M-1） ---------------- */
  adminListUsers: (params: { q?: string; role?: string; page?: number; size?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set("q", params.q);
    if (params.role) search.set("role", params.role);
    if (params.page) search.set("page", String(params.page));
    if (params.size) search.set("size", String(params.size));
    const qs = search.toString();
    return request<{
      items: Array<{
        id: number;
        username: string;
        email: string;
        role: string;
        tenantId: number;
        lastLoginAt?: string | null;
        createdAt: string;
      }>;
      total: number;
      page: number;
      size: number;
    }>(`/api/admin/users${qs ? `?${qs}` : ""}`);
  },
  adminStats: (range: "all" | "7d" | "30d" = "all") =>
    request<Record<string, string | number>>(`/api/admin/stats?range=${range}`),
  adminTrend: (days: 7 | 30 = 7) => request<TrendPoint[]>(`/api/admin/stats/trend?days=${days}`),
  adminAuditLogs: (params: { page?: number; size?: number; action?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.page) search.set("page", String(params.page));
    if (params.size) search.set("size", String(params.size));
    if (params.action) search.set("action", params.action);
    const qs = search.toString();
    return request<{ items: AuditLogItem[]; total: number; page: number; size: number }>(
      `/api/admin/audit-logs${qs ? `?${qs}` : ""}`
    );
  },
  adminSetUserStatus: (userId: number, disabled: boolean) =>
    request<{ id: number; disabled: boolean }>(`/api/admin/users/${userId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ disabled }),
    }),
  adminSetUserRole: (userId: number, role: "user" | "admin") =>
    request<{ id: number; role: string }>(`/api/admin/users/${userId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),
  adminDeleteUser: (userId: number) =>
    request<void>(`/api/admin/users/${userId}`, { method: "DELETE" }),
  adminResetPassword: (userId: number) =>
    request<{ username: string; tempPassword: string }>(`/api/admin/users/${userId}/reset-password`, {
      method: "POST",
    }),

  /* ---------------- 知识库 ---------------- */
  listKbs: () => request<KnowledgeBase[]>("/api/kb"),

  createKb: (name: string, description: string, chunkSize?: number, chunkOverlap?: number) =>
    request<KnowledgeBase>("/api/kb", {
      method: "POST",
      body: JSON.stringify({ name, description, chunkSize, chunkOverlap }),
    }),

  updateKb: (kbId: number, data: { name?: string; description?: string; chunkSize?: number; chunkOverlap?: number }) =>
    request<KnowledgeBase>(`/api/kb/${kbId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteKnowledgeBase: (kbId: number) =>
    request<void>(`/api/kb/${kbId}`, {
      method: "DELETE",
    }),

  listDocs: (kbId: number) => request<KbDocument[]>(`/api/kb/${kbId}/documents`),

  deleteDocument: (kbId: number, docId: number) =>
    request<void>(`/api/kb/${kbId}/documents/${docId}`, {
      method: "DELETE",
    }),

  uploadDoc: (kbId: number, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return request<KbDocument>(`/api/kb/${kbId}/documents`, {
      method: "POST",
      body: formData,
    });
  },

  renameDocument: (kbId: number, docId: number, fileName: string) =>
    request<KbDocument>(`/api/kb/${kbId}/documents/${docId}`, {
      method: "PATCH",
      body: JSON.stringify({ fileName }),
    }),

  batchDeleteDocuments: (kbId: number, docIds: number[]) =>
    request<{ deleted: number }>(`/api/kb/${kbId}/documents/batch-delete`, {
      method: "POST",
      body: JSON.stringify({ docIds }),
    }),

  reindexDocument: (kbId: number, docId: number) =>
    request<KbDocument>(`/api/kb/${kbId}/documents/${docId}/reindex`, {
      method: "POST",
    }),

  /** 取消处理中的文档（长任务可取消） */
  cancelDocument: (kbId: number, docId: number) =>
    request<KbDocument>(`/api/kb/${kbId}/documents/${docId}/cancel`, {
      method: "POST",
    }),

  /* ---------------- 对话 ---------------- */
  listConversations: () => request<Conversation[]>("/api/conversations"),

  createConversation: (title: string, kbId: number | null = null) =>
    request<Conversation>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ title, kbId }),
    }),

  getMessages: async (conversationId: number) => {
    const list = await request<ConversationMessage[]>(`/api/conversations/${conversationId}/messages`);
    const parseJsonField = <T,>(value: unknown): T[] | undefined => {
      if (Array.isArray(value)) return value as T[];
      if (typeof value === "string" && value.trim()) {
        try {
          const parsed = JSON.parse(value);
          return Array.isArray(parsed) ? parsed : undefined;
        } catch {
          return undefined;
        }
      }
      return undefined;
    };
    return list.map((m) => ({
      ...m,
      citations: parseJsonField<Citation>(m.citations),
      toolCalls: parseJsonField<ToolCallEvent>(m.toolCalls),
    }));
  },

  renameConversation: (id: number, title: string) =>
    request<Conversation>(`/api/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),

  pinConversation: (id: number, pinned: boolean) =>
    request<Conversation>(`/api/conversations/${id}/pin`, {
      method: "PATCH",
      body: JSON.stringify({ pinned }),
    }),

  deleteConversation: (id: number) =>
    request<void>(`/api/conversations/${id}`, {
      method: "DELETE",
    }),

  deleteAllConversations: () =>
    request<void>("/api/conversations", {
      method: "DELETE",
    }),

  /* ---------------- 会话分享（只读公开页） ---------------- */
  shareConversation: (id: number) =>
    request<{ token: string }>(`/api/conversations/${id}/share`, { method: "POST" }),

  unshareConversation: (id: number) =>
    request<void>(`/api/conversations/${id}/share`, { method: "DELETE" }),

  getSharedConversation: (token: string) =>
    request<{
      title: string;
      createdAt?: string | null;
      messages: Array<{
        role: "user" | "assistant";
        content: string;
        citations?: Citation[];
        createdAt?: string | null;
      }>;
    }>(`/api/share/${encodeURIComponent(token)}`, {}, { withAuth: false }),

  /* ---------------- 团队协作（租户成员与邀请） ---------------- */
  tenantMembers: () => request<TenantMember[]>("/api/tenant/members"),

  createTenantInvite: (role: string, expiresInHours: number) =>
    request<{ id: number; code: string; role: string; expiresInHours: number }>("/api/tenant/invites", {
      method: "POST",
      body: JSON.stringify({ role, expiresInHours }),
    }),

  tenantInvites: () => request<TenantInvite[]>("/api/tenant/invites"),

  revokeTenantInvite: (id: number) =>
    request<void>(`/api/tenant/invites/${id}`, { method: "DELETE" }),

  updateTenantMemberRole: (id: number, tenantRole: string) =>
    request<{ id: number; tenantRole: string }>(`/api/tenant/members/${id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ tenantRole }),
    }),

  removeTenantMember: (id: number) =>
    request<void>(`/api/tenant/members/${id}`, { method: "DELETE" }),

  /* ---------------- MCP 工具 ---------------- */
  listMcpTools: () => request<McpTool[]>("/api/mcp/tools"),

  registerMcpTool: (
    data: Pick<McpTool, "name" | "description" | "endpointUrl"> &
      Partial<Pick<McpTool, "method" | "headers" | "timeoutMs">>
  ) =>
    request<McpTool>("/api/mcp/tools", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateMcpTool: (
    name: string,
    data: Pick<McpTool, "name" | "description" | "endpointUrl"> &
      Partial<Pick<McpTool, "method" | "headers" | "timeoutMs">>
  ) =>
    request<McpTool>(`/api/mcp/tools/${encodeURIComponent(name)}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  toggleMcpTool: (name: string, enabled: boolean) =>
    request<McpTool>(`/api/mcp/tools/${encodeURIComponent(name)}/enabled`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    }),

  testMcpTool: (name: string, args: Record<string, unknown> = {}) =>
    request<{ name: string; ok: boolean; result: string }>(
      `/api/mcp/tools/${encodeURIComponent(name)}/test`,
      { method: "POST", body: JSON.stringify({ arguments: args }) }
    ),

  deleteMcpTool: (name: string) =>
    request<void>(`/api/mcp/tools/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),

  /* ---------------- 检索调试与评估 ---------------- */
  searchDebug: (
    kbId: number,
    query: string,
    topK = 5,
    options: { minScore?: number; vectorWeight?: number } = {}
  ) =>
    request<SearchDebugResponse>(`/api/kb/${kbId}/search-debug`, {
      method: "POST",
      body: JSON.stringify({ query, topK, ...options }),
    }),

  getDocumentChunks: (kbId: number, docId: number) =>
    request<DocumentChunk[]>(`/api/kb/${kbId}/documents/${docId}/chunks`),

  listTraces: () => request<RagTrace[]>("/api/traces"),

  listEvaluations: () => request<RagEval[]>("/api/evaluations"),

  saveEvaluation: (data: {
    kbId: number | null;
    query: string;
    topK: number;
    annotations: EvalAnnotation[];
    precisionK: number | null;
    mrr: number | null;
  }) => request<RagEval>("/api/evaluations", { method: "POST", body: JSON.stringify(data) }),

  deleteEvaluation: (id: number) => request<void>(`/api/evaluations/${id}`, { method: "DELETE" }),

  /* ---------------- 开放 API Key（M-12） ---------------- */
  listApiKeys: () => request<ApiKeyItem[]>("/api/keys"),

  createApiKey: (name: string) =>
    request<{ id: number; name: string; apiKey: string }>("/api/keys", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  revokeApiKey: (id: number) => request<void>(`/api/keys/${id}`, { method: "DELETE" }),
};

export async function streamChat(
  kbId: number | null,
  question: string,
  callbacks: {
    onCitations: (citations: Citation[]) => void;
    onToken: (text: string) => void;
    onToolCall?: (toolCall: ToolCallEvent) => void;
    onDone: () => void;
    onError: (err: string) => void;
  },
  signal?: AbortSignal,
  conversationId?: number | null,
  topK?: number,
  carryHistory?: boolean,
  /** 重试/重新生成时传 false：后端不再重复落库用户消息（严重 #4） */
  persistUserMessage?: boolean
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (getAuthMode() === "header") {
    const token = getLegacyToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({
      kbId,
      question,
      conversationId: conversationId ?? undefined,
      topK: topK ?? undefined,
      carryHistory: carryHistory ?? undefined,
      persistUserMessage: persistUserMessage === false ? false : undefined,
    }),
    signal,
  });

  if (res.status === 401 && typeof window !== "undefined") {
    clearLocalCredentials();
    window.dispatchEvent(new Event("nexusrag:unauthorized"));
  }

  if (!res.ok || !res.body) {
    let message = `无法连接流式问答服务 (${res.status})`;
    try {
      const errText = await res.text();
      const parsed = JSON.parse(errText);
      if (parsed?.message) message = parsed.message;
    } catch {
      // keep fallback message
    }
    callbacks.onError(message);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let doneCalled = false;

  const dispatchEventBlock = (rawEvent: string) => {
    const lines = rawEvent.split("\n");
    let eventName = "message";
    let dataStr = "";
    for (const line of lines) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      if (line.startsWith("data:")) dataStr += line.slice(5).trim();
    }
    if (!dataStr) return;

    if (eventName === "citations") {
      callbacks.onCitations(JSON.parse(dataStr));
    } else if (eventName === "tool_call") {
      callbacks.onToolCall?.(JSON.parse(dataStr));
    } else if (eventName === "error") {
      const parsed = JSON.parse(dataStr);
      callbacks.onError(friendlyModelMessage(parsed.message || "服务暂时不可用，请稍后重试"));
      doneCalled = true;
    } else if (eventName === "token") {
      const parsed = JSON.parse(dataStr);
      callbacks.onToken(parsed.text || "");
    } else if (eventName === "done") {
      doneCalled = true;
      callbacks.onDone();
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const rawEvent of events) {
      dispatchEventBlock(rawEvent);
    }
  }

  if (buffer.trim()) {
    dispatchEventBlock(buffer);
  }
  if (!doneCalled) {
    callbacks.onDone();
  }
}
