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
  content: string;
  score: number;
}

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("nexusrag_token");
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

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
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

  listDocs: (kbId: number) => request<KbDocument[]>(`/api/kb/${kbId}/documents`),

  uploadDoc: (kbId: number, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return request<KbDocument>(`/api/kb/${kbId}/documents`, {
      method: "POST",
      body: formData,
    });
  },
};

export async function streamChat(
  kbId: number | null,
  question: string,
  callbacks: {
    onCitations: (citations: Citation[]) => void;
    onToken: (text: string) => void;
    onDone: () => void;
    onError: (err: string) => void;
  },
  signal?: AbortSignal
) {
  const token = getToken();
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ kbId, question }),
    signal,
  });

  if (!res.ok || !res.body) {
    callbacks.onError("无法连接流式问答服务");
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const rawEvent of events) {
      const lines = rawEvent.split("\n");
      let eventName = "message";
      let dataStr = "";
      for (const line of lines) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;

      if (eventName === "citations") {
        callbacks.onCitations(JSON.parse(dataStr));
      } else if (eventName === "token") {
        const parsed = JSON.parse(dataStr);
        callbacks.onToken(parsed.text || "");
      } else if (eventName === "done") {
        callbacks.onDone();
      }
    }
  }
}
