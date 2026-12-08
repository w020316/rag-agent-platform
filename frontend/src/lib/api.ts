const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8080";

export interface KnowledgeBase {
  id: number;
  name: string;
  description: string;
  createdAt: string;
}

export interface KbDocument {
  id: number;
  kbId: number;
  fileName: string;
  fileType: string;
  status: "PENDING" | "PROCESSING" | "READY" | "FAILED";
  chunkCount: number;
  errorMessage?: string;
}

export interface Citation {
  chunkId: number;
  docId: number;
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
  fileName?: string;
  content: string;
  vectorScore?: number;
  fulltextScore?: number;
  rerankScore?: number;
  score?: number;
}

export interface SearchDebugResponse {
  chunks: SearchDebugChunk[];
  latencyMs?: number;
  query?: string;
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
  headers?: Record<string, string>;
  createdAt?: string;
}

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("nexusrag_token");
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

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetchWithRetry(`${API_BASE}${path}`, { ...options, headers }, 1);
  if (res.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("nexusrag_token");
    localStorage.removeItem("nexusrag_user");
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
}

export const api = {
  login: (username: string, password: string) =>
    request<{ token: string; username: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  register: (username: string, password: string) =>
    request<{ token: string; username: string }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  listKbs: () => request<KnowledgeBase[]>("/api/kb"),

  createKb: (name: string, description: string) =>
    request<KnowledgeBase>("/api/kb", {
      method: "POST",
      body: JSON.stringify({ name, description }),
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

  deleteConversation: (id: number) =>
    request<void>(`/api/conversations/${id}`, {
      method: "DELETE",
    }),

  listMcpTools: () => request<McpTool[]>("/api/mcp/tools"),

  registerMcpTool: (data: Omit<McpTool, "createdAt">) =>
    request<McpTool>("/api/mcp/tools", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  deleteMcpTool: (name: string) =>
    request<void>(`/api/mcp/tools/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),

  searchDebug: (kbId: number, query: string, topK = 5) =>
    request<SearchDebugResponse>(`/api/kb/${kbId}/search-debug`, {
      method: "POST",
      body: JSON.stringify({ query, topK }),
    }),

  getDocumentChunks: (kbId: number, docId: number) =>
    request<DocumentChunk[]>(`/api/kb/${kbId}/documents/${docId}/chunks`),

  listTraces: () => request<RagTrace[]>("/api/traces"),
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
  topK?: number
) {
  const token = getToken();
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      kbId,
      question,
      conversationId: conversationId ?? undefined,
      topK: topK ?? undefined,
    }),
    signal,
  });

  if (res.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("nexusrag_token");
    localStorage.removeItem("nexusrag_user");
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
      callbacks.onError(parsed.message || "服务暂时不可用，请稍后重试");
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
