import { pushRateLimitRetry, clearRateLimitRetry } from "./rateLimitNotice";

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
  /** 文档版本：同名词覆盖更新时递增 */
  version?: number;
  updatedAt?: string;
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
  folderId?: number | null;
  tag?: string | null;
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
  /** 回答反馈：like / dislike / null */
  feedback?: string | null;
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
  lexicalFallback?: boolean;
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
  /** 所属知识库 ID（一键沉淀评估用例用） */
  kbId?: number | null;
  conversationId?: number | null;
  conversationTitle?: string | null;
  kbName?: string | null;
  userId?: number | null;
  answerPreview?: string | null;
  retrievalMs?: number | null;
  ttftMs?: number | null;
  toolCallsJson?: string | null;
  toolCalls?: Array<Record<string, unknown>> | null;
  retrievedChunkIds?: number[] | null;
  createdAt: string;
  chunkDetails?: Array<{
    chunkId: number;
    docId?: number | null;
    kbId?: number | null;
    chunkIndex?: number | null;
    fileName?: string | null;
    missing?: boolean;
  }>;
  rerankScores?: Array<Record<string, unknown>>;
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
  /** 参数 Schema（JSON Schema 格式 JSON 对象文本）：Agent 据此构造调用参数 */
  inputSchema?: string | null;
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
  retrievedChunkIds?: number[] | null;
  annotatedCount?: number | null;
  annotatedPrecision?: number | null;
  metricVersion?: string | null;
  createdAt: string;
}

export interface ApiKeyItem {
  id: number;
  name: string;
  keyPrefix: string;
  revoked: boolean;
  lastUsedAt?: string | null;
  createdAt?: string | null;
  scopes?: string[] | string | null;
  expiresAt?: string | null;
}

export interface DeletionImpact {
  conversations: number;
  evaluations: number;
  batches: number;
  traces: number;
  [key: string]: number;
}

export interface GovernanceConversation {
  id: number;
  userId: number;
  username?: string;
  title: string;
  kbId?: number | null;
  messageCount: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface MailOpsStatus {
  configured: boolean;
  available: boolean;
  cooldownRemainingSec: number;
}

export interface AdminOpsStatus {
  mail: MailOpsStatus;
  rerank: { externalEnabled: boolean; mode: "external" | "lexicalFallback" | string; model?: string | null };
  instance: { uptimeSeconds: number; note?: string | null };
}

export interface DataIntegrityCounts {
  [key: string]: unknown;
}

export interface DeleteAccountPayload {
  password: string;
  confirmUsername: string;
}

export interface AdminConfigData {
  minScore: number;
  rateLimitPerMinute: number;
  chatModel?: string;
  embeddingModel?: string;
  traceRetentionDays?: number;
}

export interface UserProfile {
  username: string;
  nickname?: string;
  avatar?: string;
  email: string;
  role: string;
  /** 租户内角色：OWNER / ADMIN / MEMBER / VIEWER */
  tenantRole?: string;
  tenantId: number;
}

export interface ConversationFolder {
  id: number;
  name: string;
  conversationCount: number;
  createdAt?: string | null;
}

export interface MessageSearchHit {
  messageId: number;
  conversationId: number;
  title: string;
  snippet: string;
  createdAt?: string | null;
}

export interface SharedConversationInfo {
  token: string;
  expiresAt?: string | null;
  hasPassword?: boolean;
  viewCount?: number;
  lastViewedAt?: string | null;
}

/** 当前会话的分享设置（v2.8.0：弹窗回填有效期与是否已设密码；后端绝不返回密码） */
export interface ShareSettings {
  shared: boolean;
  token?: string | null;
  expiresAt?: string | null;
  hasPassword?: boolean;
  viewCount?: number;
  lastViewedAt?: string | null;
}

/** 模型通道状态（GET /api/ai/providers，不含 apiKey / baseUrl） */
export interface AiProviderStatus {
  name: string;
  role: string;
  model: string;
  status: "UP" | "COOLING" | "DOWN";
  cooldownRemainingSec: number;
  lastError?: string | null;
}

export interface ShareListItem extends Conversation {
  shareExpiresAt?: string | null;
  shareViewCount?: number;
  shareLastViewedAt?: string | null;
  hasPassword?: boolean;
}

export interface EvalBatchItem {
  id: number;
  query: string;
  expectedChunkIds: number[];
  hitChunkIds: number[];
  precisionK?: number | null;
  mrr?: number | null;
  latencyMs?: number;
  staleExpectedChunkIds?: number[];
  stale?: boolean;
}

export interface EvalBatchCompareItem {
  query: string;
  status: "improved" | "regressed" | "same" | "added" | "removed";
  baselinePrecision?: number | null;
  comparePrecision?: number | null;
  baselineMrr?: number | null;
  compareMrr?: number | null;
  precisionDelta?: number | null;
  mrrDelta?: number | null;
  baselineHitChunkIds?: number[];
  compareHitChunkIds?: number[];
}

export interface EvalBatch {
  id: number;
  name: string;
  kbId?: number | null;
  topK: number;
  itemCount: number;
  avgPrecision?: number | null;
  avgMrr?: number | null;
  createdAt?: string | null;
  items?: EvalBatchItem[];
}

export interface TenantRow {
  tenantId: number;
  ownerName?: string | null;
  members: number;
  kbCount: number;
  docCount: number;
  conversationCount: number;
  lastActiveAt?: string | null;
}

export interface SessionInfo {
  id: number;
  userAgent?: string | null;
  ip?: string | null;
  createdAt?: string | null;
  lastSeenAt?: string | null;
  current: boolean;
}

export interface AdminHealth {
  startedAt: string;
  uptimeSeconds: number;
  totalRequests: number;
  failedRequests: number;
  failureRate: number;
  failedByPath: Record<string, number>;
  dbUp: boolean;
  traceCount24h: number;
  avgLatencyMs24h: number;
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
  nickname?: string | null;
  avatar?: string | null;
  email?: string | null;
  role: string;
  tenantRole: string;
  disabled: boolean;
  conversationCount?: number;
  messageCount?: number;
  createdAt?: string | null;
  lastLoginAt?: string | null;
}

export interface TenantInvite {
  id: number;
  code: string;
  role: string;
  email?: string | null;
  note?: string | null;
  department?: string | null;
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
  }, 8000);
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
    return "上游模型服务限流中（请求过于频繁或配额受限），系统已自动退避重试并切换备用通道；请稍后重试，若持续出现请检查模型服务配额";
  }
  if (lower.includes("503") || lower.includes("service unavailable") || lower.includes("502") || lower.includes("bad gateway") || lower.includes("504") || lower.includes("gateway timeout")) {
    return "上游模型服务暂时不可用（服务端异常），系统会自动退避重试并切换备用通道，请稍后重试";
  }
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "模型服务响应超时，请稍后重试";
  }
  return m.trim();
}

export class ApiError extends Error {
  status?: number;
  retryAfterSec?: number;
  gatewayBlocked?: boolean;
  timeout?: boolean;

  constructor(
    message: string,
    fields: { status?: number; retryAfterSec?: number; gatewayBlocked?: boolean; timeout?: boolean } = {}
  ) {
    super(message);
    this.name = "ApiError";
    this.status = fields.status;
    this.retryAfterSec = fields.retryAfterSec;
    this.gatewayBlocked = fields.gatewayBlocked;
    this.timeout = fields.timeout;
  }
}

const GATEWAY_BLOCKED_MESSAGE =
  "搜索内容包含触发网关安全防火墙的特殊字符组合（如部分 SQL 语法片段），请改用自然语言描述后重试。这并非服务器宕机。";
const REQUEST_TIMEOUT_MESSAGE = "服务响应超时（可能云端实例正在唤醒），请稍后重试或点击重试按钮";
const STREAM_WAKE_MESSAGE = "连接中断或云端服务仍在唤醒（免费实例唤醒约需 2–4 分钟），请点击重试";

function parseRetryAfterSec(header: string | null, fallback = 2): number {
  if (!header) return fallback;
  const numeric = Number(header);
  if (Number.isFinite(numeric) && numeric >= 0) return numeric;
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) return Math.max(0.5, (dateMs - Date.now()) / 1000);
  return fallback;
}

function buildErrorFromBody(res: Response, text: string): ApiError {
  const requestId = res.headers.get("X-Request-Id");
  const suffix = requestId ? `（请求 ID: ${requestId}）` : "";
  const contentType = (res.headers.get("Content-Type") || "").toLowerCase();
  const trimmed = text.trim();
  const looksHtml = contentType.includes("text/html") || /<html\b|<title>\s*Blocked/i.test(trimmed);
  let json: { code?: number; message?: string; data?: unknown } | null = null;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object") json = parsed;
  } catch {
    // 非 JSON 响应（网关 HTML / 代理文本）
  }

  if (res.status === 403 && looksHtml && !(json && ("message" in json || "code" in json))) {
    return new ApiError(GATEWAY_BLOCKED_MESSAGE, { status: 403, gatewayBlocked: true });
  }

  const retryAfterHeader = res.headers.get("Retry-After");
  if (res.status === 429 || json?.code === 429) {
    const rawSec = parseRetryAfterSec(retryAfterHeader, 2);
    const sec = Number.isInteger(rawSec) && rawSec > 0 ? rawSec : Math.max(1, Math.ceil(rawSec));
    return new ApiError(`请求过于频繁，请在 ${sec} 秒后重试`, { status: 429, retryAfterSec: sec });
  }

  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return new ApiError(`云端服务正在唤醒或暂时不可用（HTTP ${res.status}），请稍后重试`, { status: res.status });
  }

  if (json && res.status >= 200 && res.status < 300 && (json.code === 200 || json.code === undefined)) {
    return new ApiError("响应格式异常", { status: res.status });
  }

  if (json?.message) {
    const bizCode = typeof json.code === "number" && json.code >= 400 ? json.code : undefined;
    const status = res.status >= 400 ? res.status : bizCode ?? res.status;
    return new ApiError(`${json.message}${suffix}`, { status });
  }

  if (!looksHtml && !text.trim() && !res.ok) {
    return new ApiError(`服务暂不可用 (${res.status})${suffix}`, { status: res.status });
  }

  return new ApiError(
    `${res.ok ? "响应格式异常" : `服务暂不可用 (${res.status})`}${suffix}`,
    { status: res.status }
  );
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => "");
  return buildErrorFromBody(res, text);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const TTL_CACHEABLE_PATHS = new Set([
  "/api/auth/me",
  "/api/kb",
  "/api/conversations",
  "/api/conversations/folders",
  "/api/mcp/tools",
]);
const TTL_CACHE_MS = 20_000;
const ttlCache = new Map<string, { at: number; data: unknown }>();
const inFlightGet = new Map<string, Promise<unknown>>();

function cloneJson<T>(value: T): T {
  try {
    if (typeof structuredClone === "function") return structuredClone(value);
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function tokenScopeKey(): string {
  return getAuthMode() === "header" ? `header:${getLegacyToken() ?? ""}` : "cookie";
}

export function invalidateApiCache(prefix?: string) {
  if (!prefix) {
    ttlCache.clear();
    return;
  }
  for (const key of Array.from(ttlCache.keys())) {
    if (key.includes(prefix)) ttlCache.delete(key);
  }
}

function clearAllApiCaches() {
  ttlCache.clear();
  inFlightGet.clear();
  clearRateLimitRetry();
}

export async function request<T>(
  path: string,
  options: RequestInit = {},
  opts: { withAuth?: boolean; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
  const withAuth = opts.withAuth !== false;
  const method = (options.method || "GET").toUpperCase();
  const isGet = method === "GET" || method === "HEAD";
  const isCacheableGet = method === "GET" && TTL_CACHEABLE_PATHS.has(path);
  const cacheKey = `${tokenScopeKey()}|${path}`;
  const url = `${API_BASE}${path}`;

  if (isCacheableGet) {
    const cached = ttlCache.get(cacheKey);
    if (cached && Date.now() - cached.at < TTL_CACHE_MS) return cloneJson(cached.data as T);
    const pending = inFlightGet.get(cacheKey);
    if (pending) return cloneJson((await pending) as T);
  }

  const execute = async (): Promise<T> => {
    const headers: Record<string, string> = { ...(options.headers as Record<string, string>) };
    if (withAuth && getAuthMode() === "header") {
      const token = getLegacyToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
    if (!(options.body instanceof FormData) && !headers["Content-Type"] && method !== "GET" && method !== "HEAD") {
      headers["Content-Type"] = "application/json";
    }

    const timeoutMs = opts.timeoutMs ?? 120_000;
    const abortController = new AbortController();
    let timedOut = false;
    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, timeoutMs);
    const externalSignal = opts.signal;
    const onExternalAbort = () => abortController.abort();
    if (externalSignal) {
      if (externalSignal.aborted) abortController.abort();
      else externalSignal.addEventListener("abort", onExternalAbort);
    }

    const doneSlow = noteSlowStart();
    let rateLimitRetries = 0;
    try {
      while (true) {
        let res: Response;
        try {
          res = await fetchWithRetry(
            url,
            { ...options, headers, credentials: "include", signal: abortController.signal },
            2,
            () => timedOut || abortController.signal.aborted
          );
        } catch (err) {
          if (externalSignal?.aborted) throw err;
          if (timedOut || (err instanceof DOMException && err.name === "AbortError")) {
            throw new ApiError(REQUEST_TIMEOUT_MESSAGE, { timeout: true });
          }
          throw new ApiError("连接中断或云端服务仍在唤醒（免费实例唤醒约需 2–4 分钟），请稍后重试");
        }

        if (res.status === 429) {
          const rawRetryAfter = parseRetryAfterSec(res.headers.get("Retry-After"), 2);
          if (isGet && rateLimitRetries < 2) {
            rateLimitRetries++;
            const clamped = Math.min(15, Math.max(0.5, rawRetryAfter));
            const waitSec = clamped * (1 + (Math.random() * 0.3 - 0.15));
            pushRateLimitRetry(Math.ceil(waitSec * 10) / 10, true);
            await sleep(waitSec * 1000, abortController.signal);
            continue;
          }
          const sec = Number.isInteger(rawRetryAfter) && rawRetryAfter > 0
            ? rawRetryAfter
            : Math.max(1, Math.ceil(rawRetryAfter));
          if (!isGet) pushRateLimitRetry(sec, false);
          throw new ApiError(`请求过于频繁，请在 ${sec} 秒后重试`, { status: 429, retryAfterSec: sec });
        }

        if (res.status === 401 && typeof window !== "undefined" && withAuth) {
          clearLocalCredentials();
          window.dispatchEvent(new Event("nexusrag:unauthorized"));
        }

        const text = await res.text();
        const parsedProbe = (() => {
          try {
            return JSON.parse(text) as { code?: number };
          } catch {
            return null;
          }
        })();
        if (!res.ok || (parsedProbe && parsedProbe.code !== undefined && parsedProbe.code !== 200)) {
          throw buildErrorFromBody(res, text);
        }
        if (!parsedProbe) {
          throw buildErrorFromBody(res, text);
        }

        if (method !== "GET" && method !== "HEAD") {
          invalidateApiCache();
          clearRateLimitRetry();
        }
        const data = (parsedProbe as { data?: T }).data as T;
        if (isCacheableGet) ttlCache.set(cacheKey, { at: Date.now(), data });
        return data;
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err instanceof DOMException && err.name === "AbortError") {
        if (externalSignal?.aborted) throw err;
        throw new ApiError(REQUEST_TIMEOUT_MESSAGE, { timeout: true });
      }
      if (err instanceof Error) {
        const wrapped = new ApiError(err.message || "请求失败");
        wrapped.status = (err as { status?: number }).status;
        throw wrapped;
      }
      throw new ApiError("请求失败，请稍后重试");
    } finally {
      clearTimeout(timeoutTimer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
      doneSlow?.();
    }
  };

  if (isCacheableGet) {
    const promise = execute();
    inFlightGet.set(cacheKey, promise);
    try {
      return cloneJson(await promise);
    } finally {
      if (inFlightGet.get(cacheKey) === promise) inFlightGet.delete(cacheKey);
    }
  }
  return execute();
}

function clearLocalCredentials() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("nexusrag_token");
  localStorage.removeItem("nexusrag_user");
  localStorage.removeItem("nexusrag_auth_mode");
  authMode = null;
  clearAllApiCaches();
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retries = 2,
  isAborted?: () => boolean
): Promise<Response> {
  let attempt = 0;
  while (true) {
    try {
      const res = await fetch(url, options);
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
        const baseMs = attempt === 0 ? 1000 : 2000;
        attempt++;
        await sleep(baseMs + Math.floor(Math.random() * 250), options.signal ?? undefined);
        continue;
      }
      return res;
    } catch (err) {
      if ((err as Error)?.name === "AbortError" || isAborted?.() || options.signal?.aborted) {
        throw err;
      }
      if (attempt < retries) {
        const baseMs = attempt === 0 ? 1000 : 2000;
        attempt++;
        await sleep(baseMs + Math.floor(Math.random() * 250), options.signal ?? undefined);
        continue;
      }
      throw err;
    }
  }
}

/** 无需登录的存活探针：优先轻量 /api/health/live，旧后端 404 时回退 /api/health */
export async function probeBackendLive(timeoutMs = 8000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res = await fetch(`${API_BASE}/api/health/live`, { cache: "no-store", signal: controller.signal });
    if (res.status === 404) {
      res = await fetch(`${API_BASE}/api/health`, { cache: "no-store", signal: controller.signal });
    }
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  /** 登录并探测 Cookie 通道；Cookie 可用时不落地 token（C-14） */
  login: async (username: string, password: string) => {
    const res = await request<{ token: string; username: string; tenantId?: number }>(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify({ username, password }) },
      // 冷启动等待改由登录页「唤醒轮询」状态机接管：单次请求 75 秒超时后进入蓝色轮询态（可取消），避免长时间卡在无取消按钮的等待里
      { withAuth: false, timeoutMs: 75_000 }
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

  register: async (username: string, password: string, inviteCode?: string, email?: string) => {
    const res = await request<{ token: string; username: string; tenantId?: number }>(
      "/api/auth/register",
      { method: "POST", body: JSON.stringify({ username, password, inviteCode, email }) },
      { withAuth: false, timeoutMs: 75_000 }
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
      // 登出请求最多等待 6 秒：后端无响应时也不阻塞跳转登录页
      await request<void>("/api/auth/logout", { method: "POST" }, { withAuth: false, timeoutMs: 6000 });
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

  updateProfile: (data: { email?: string; nickname?: string; avatar?: string }) =>
    request<{ username: string; nickname?: string; avatar?: string; email: string }>("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  sessions: () => request<SessionInfo[]>("/api/auth/sessions"),

  myAuditLogs: (params: { page?: number; size?: number; action?: string; from?: string; to?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.page) search.set("page", String(params.page));
    if (params.size) search.set("size", String(params.size));
    if (params.action) search.set("action", params.action);
    if (params.from) search.set("from", params.from);
    if (params.to) search.set("to", params.to);
    const qs = search.toString();
    return request<{ items: AuditLogItem[]; total: number; page: number; size: number }>(
      `/api/auth/audit-logs${qs ? `?${qs}` : ""}`
    );
  },

  revokeSession: (id: number) =>
    request<void>(`/api/auth/sessions/${id}`, { method: "DELETE" }),

  revokeOtherSessions: () =>
    request<{ revoked: number }>("/api/auth/sessions", { method: "DELETE" }),

  revokeStaleSessions: (days = 30) =>
    request<{ revoked: number }>(`/api/auth/sessions/stale?days=${days}`, { method: "DELETE" }),

  forgotPassword: (account: string, opts: { timeoutMs?: number } = {}) =>
    request<{ mailConfigured?: boolean; mailAvailable?: boolean; emailSent?: boolean; message: string }>(
      "/api/auth/forgot",
      {
        method: "POST",
        body: JSON.stringify({ account }),
      },
      { timeoutMs: opts.timeoutMs }
    ),

  resetPassword: (token: string, newPassword: string) =>
    request<void>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    }),

  validateResetToken: (token: string) =>
    request<{ valid: boolean; reason: "ok" | "missing" | "invalid" | "expired" | "used" }>(
      `/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`
    ),

  deleteAccount: (data: DeleteAccountPayload) =>
    request<void>("/api/auth/account", { method: "DELETE", body: JSON.stringify(data) }, { timeoutMs: 30_000 }),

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
        disabled?: boolean;
        tenantRole?: string;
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
  adminAuditLogs: (params: {
    page?: number;
    size?: number;
    action?: string;
    q?: string;
    from?: string;
    to?: string;
  } = {}) => {
    const search = new URLSearchParams();
    if (params.page) search.set("page", String(params.page));
    if (params.size) search.set("size", String(params.size));
    if (params.action) search.set("action", params.action);
    if (params.q) search.set("q", params.q);
    if (params.from) search.set("from", params.from);
    if (params.to) search.set("to", params.to);
    const qs = search.toString();
    return request<{ items: AuditLogItem[]; total: number; page: number; size: number }>(
      `/api/admin/audit-logs${qs ? `?${qs}` : ""}`
    );
  },
  adminDeleteTenant: (tenantId: number) =>
    request<{ tenantId: number; deletedUsers: number }>(`/api/admin/tenants/${tenantId}`, {
      method: "DELETE",
    }),
  adminTenants: (params: { q?: string; page?: number; size?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set("q", params.q);
    if (params.page) search.set("page", String(params.page));
    if (params.size) search.set("size", String(params.size));
    const qs = search.toString();
    return request<{ items: TenantRow[]; total: number; page: number; size: number }>(
      `/api/admin/tenants${qs ? `?${qs}` : ""}`
    );
  },
  adminBatchUsers: (action: "disable" | "enable" | "delete", ids: number[]) =>
    request<{ affected: number; skipped: string[] }>("/api/admin/users/batch", {
      method: "POST",
      body: JSON.stringify({ action, ids }),
    }),
  adminConfig: () => request<AdminConfigData>("/api/admin/config"),
  adminUpdateConfig: (data: { minScore?: number; rateLimitPerMinute?: number; traceRetentionDays?: number }) =>
    request<AdminConfigData>("/api/admin/config", { method: "PUT", body: JSON.stringify(data) }),
  getAdminOpsStatus: () => request<AdminOpsStatus>("/api/admin/ops-status"),
  resetMailCircuit: () =>
    request<{ mail?: MailOpsStatus; configured?: boolean; available?: boolean; cooldownRemainingSec?: number }>(
      "/api/admin/mail/reset",
      { method: "POST" }
    ),
  sendAdminTestMail: () =>
    request<{ sent: boolean; message: string }>("/api/admin/mail/test", { method: "POST" }),
  scanDataOrphans: () => request<DataIntegrityCounts>("/api/admin/data-integrity/orphans"),
  cleanupDataOrphans: () => request<DataIntegrityCounts>("/api/admin/data-integrity/cleanup", { method: "POST" }),
  adminHealth: () => request<AdminHealth>("/api/admin/health"),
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
  adminResetPassword: (userId: number, password?: string) =>
    request<{ username: string; tempPassword: string | null; custom?: boolean }>(
      `/api/admin/users/${userId}/reset-password`,
      {
        method: "POST",
        ...(password ? { body: JSON.stringify({ password }) } : {}),
      }
    ),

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

  deleteKnowledgeBase: (
    kbId: number,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ) =>
    request<{
      unboundConversations?: number;
      conversations?: number;
      deletedEvaluations?: number;
      evaluations?: number;
      [key: string]: unknown;
    } | null>(
      `/api/kb/${kbId}`,
      {
        method: "DELETE",
      },
      { timeoutMs: opts?.timeoutMs ?? 60_000, signal: opts?.signal }
    ),

  getKbDeletionImpact: (kbId: number) => request<DeletionImpact>(`/api/kb/${kbId}/deletion-impact`),

  listDocs: (kbId: number) => request<KbDocument[]>(`/api/kb/${kbId}/documents`),

  deleteDocument: (kbId: number, docId: number) =>
    request<void>(`/api/kb/${kbId}/documents/${docId}`, {
      method: "DELETE",
    }),

  uploadDoc: (kbId: number, file: File, overwrite = false, signal?: AbortSignal) => {
    const formData = new FormData();
    formData.append("file", file);
    return request<KbDocument>(`/api/kb/${kbId}/documents${overwrite ? "?overwrite=true" : ""}`, {
      method: "POST",
      body: formData,
    }, { signal });
  },

  batchMoveDocuments: (kbId: number, docIds: number[], targetKbId: number) =>
    request<{ moved: number }>(`/api/kb/${kbId}/documents/batch-move`, {
      method: "POST",
      body: JSON.stringify({ docIds, targetKbId }),
    }, { timeoutMs: 30_000 }),

  batchReindexDocuments: (kbId: number, docIds: number[]) =>
    request<{ submitted: number }>(`/api/kb/${kbId}/documents/batch-reindex`, {
      method: "POST",
      body: JSON.stringify({ docIds }),
    }),

  /* ---------------- 大文件分片上传（断点续传） ---------------- */
  initChunkedUpload: (kbId: number, fileName: string, fileSize: number, totalParts: number) =>
    request<{ uploadId: string; fileName: string; totalParts: number; uploadedParts: number[] }>(
      `/api/kb/${kbId}/uploads`,
      { method: "POST", body: JSON.stringify({ fileName, fileSize, totalParts }) }
    ),

  resumeChunkedUpload: (kbId: number, fileName: string, fileSize: number) =>
    request<{ uploadId: string; fileName: string; totalParts: number; uploadedParts: number[] } | null>(
      `/api/kb/${kbId}/uploads/resume?fileName=${encodeURIComponent(fileName)}&fileSize=${fileSize}`
    ),

  uploadChunk: (kbId: number, uploadId: string, index: number, chunk: Blob, signal?: AbortSignal) => {
    const formData = new FormData();
    formData.append("file", chunk, `part-${index}`);
    return request<{ index: number; uploadedParts: number[] }>(
      `/api/kb/${kbId}/uploads/${uploadId}/parts/${index}`,
      { method: "PUT", body: formData },
      { signal }
    );
  },

  completeChunkedUpload: (kbId: number, uploadId: string, overwrite = false) =>
    request<KbDocument>(
      `/api/kb/${kbId}/uploads/${uploadId}/complete${overwrite ? "?overwrite=true" : ""}`,
      { method: "POST" }
    ),

  cancelChunkedUpload: (kbId: number, uploadId: string) =>
    request<void>(`/api/kb/${kbId}/uploads/${uploadId}`, { method: "DELETE" }),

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

  /** 更新会话绑定的知识库（P0-1）：null 表示不使用知识库 */
  updateConversationKb: (id: number, kbId: number | null) =>
    request<Conversation>(`/api/conversations/${id}/kb`, {
      method: "PATCH",
      body: JSON.stringify({ kbId }),
    }),

  pinConversation: (id: number, pinned: boolean) =>
    request<Conversation>(`/api/conversations/${id}/pin`, {
      method: "PATCH",
      body: JSON.stringify({ pinned }),
    }),

  deleteConversation: (id: number, deleteTraces = false) =>
    request<void>(`/api/conversations/${id}${deleteTraces ? "?deleteTraces=true" : ""}`, {
      method: "DELETE",
    }),

  cancelChat: (conversationId?: number | null) =>
    request<{ cancelled: boolean; persisted?: boolean; contentLength?: number; messageId?: number }>(
      "/api/chat/cancel",
      { method: "POST", body: JSON.stringify({ conversationId: conversationId ?? null }) },
      { timeoutMs: 8000 }
    ),

  listGovernanceConversations: (userId: number) =>
    request<GovernanceConversation[] | { items: GovernanceConversation[] }>(
      `/api/conversations/governance/list?userId=${encodeURIComponent(String(userId))}`
    ),

  adminDeleteConversation: (id: number, deleteTraces = false) =>
    request<void>(
      `/api/conversations/governance/${id}?deleteTraces=${deleteTraces ? "true" : "false"}`,
      { method: "DELETE" }
    ),

  deleteAllConversations: (deleteTraces = false) =>
    request<void>(`/api/conversations${deleteTraces ? "?deleteTraces=true" : ""}`, {
      method: "DELETE",
    }),

  /* ---------------- 会话分享（只读公开页） ---------------- */
  shareConversation: (id: number, options: { expiresInHours?: number | null; password?: string | null } = {}) =>
    request<SharedConversationInfo>(`/api/conversations/${id}/share`, {
      method: "POST",
      // 仅提交实际改动的字段：未改有效期不传 expiresInHours，未改密码不传 password
      body: JSON.stringify({
        ...(options.expiresInHours !== undefined ? { expiresInHours: options.expiresInHours } : {}),
        ...(options.password ? { password: options.password } : {}),
      }),
    }, { timeoutMs: 20_000 }),

  /** 当前会话的分享设置（有效期 / 是否已设密码，用于弹窗回填） */
  getShareSettings: (id: number) =>
    request<ShareSettings>(`/api/conversations/${id}/share`),

  unshareConversation: (id: number) =>
    request<void>(`/api/conversations/${id}/share`, { method: "DELETE" }),

  listShares: () => request<ShareListItem[]>("/api/conversations/shares"),

  /** 模型通道状态（主通道 + AI_FALLBACKS 备用通道，失败静默降级由调用方处理） */
  listAiProviders: () => request<AiProviderStatus[]>("/api/ai/providers"),

  /** 回答反馈闭环：对会话内的助手消息点赞/点踩，feedback 为空清除 */
  setMessageFeedback: (conversationId: number, messageId: number, feedback: "like" | "dislike" | null) =>
    request<{ messageId: number; feedback: string | null }>(
      `/api/conversations/${conversationId}/messages/${messageId}/feedback`,
      { method: "POST", body: JSON.stringify({ feedback }) }
    ),

  getSharedConversation: (token: string, password?: string) =>
    request<{
      title: string;
      createdAt?: string | null;
      expiresAt?: string | null;
      messages: Array<{
        role: "user" | "assistant";
        content: string;
        citations?: Citation[];
        toolCalls?: ToolCallEvent[];
        createdAt?: string | null;
      }>;
    }>(
      `/api/share/${encodeURIComponent(token)}${password ? "/access" : ""}`,
      password
        ? { method: "POST", body: JSON.stringify({ password }) }
        : {},
      { withAuth: false }
    ),

  /* ---------------- 会话文件夹 / 标签 / 消息搜索 ---------------- */
  listFolders: () => request<ConversationFolder[]>("/api/conversations/folders"),

  createFolder: (name: string) =>
    request<ConversationFolder>("/api/conversations/folders", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  renameFolder: (id: number, name: string) =>
    request<ConversationFolder>(`/api/conversations/folders/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  deleteFolder: (id: number) =>
    request<void>(`/api/conversations/folders/${id}`, { method: "DELETE" }),

  moveConversationToFolder: (id: number, folderId: number | null) =>
    request<Conversation>(`/api/conversations/${id}/folder`, {
      method: "PATCH",
      body: JSON.stringify({ folderId }),
    }),

  setConversationTag: (id: number, tag: string | null) =>
    request<Conversation>(`/api/conversations/${id}/tag`, {
      method: "PATCH",
      body: JSON.stringify({ tag }),
    }),

  searchMessages: (q: string) =>
    request<MessageSearchHit[]>(`/api/conversations/search?q=${encodeURIComponent(q)}`),

  /* ---------------- 团队协作（租户成员与邀请） ---------------- */
  tenantMembers: (params: { q?: string; page?: number; size?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set("q", params.q);
    if (params.page) search.set("page", String(params.page));
    if (params.size) search.set("size", String(params.size));
    const qs = search.toString();
    return request<{ items: TenantMember[]; total: number; page: number; size: number }>(
      `/api/tenant/members${qs ? `?${qs}` : ""}`
    );
  },

  createTenantInvite: (
    role: string,
    expiresInHours: number,
    note?: string,
    department?: string,
    /** 可选：被邀请人邮箱，后端邮件服务已配置时直发邀请邮件 */
    email?: string
  ) =>
    request<{
      id: number;
      code: string;
      role: string;
      expiresInHours: number;
      note?: string;
      department?: string;
      email?: string;
      /** true=邀请邮件已直发（当前后端改异步队列投递，多为 false） */
      emailSent?: boolean;
      /** true=邀请邮件已提交异步投递队列（不代表 SMTP 已投递成功） */
      emailQueued?: boolean;
      /** 异步投递或失败时的服务端说明文案 */
      emailNotice?: string | null;
      /** 邮件发送失败时的原因提示（如 SMTP 不可用/超时），供前端显式提示 */
      emailError?: string | null;
      mailConfigured?: boolean;
      mailAvailable?: boolean;
    }>(
      "/api/tenant/invites",
      {
        method: "POST",
        body: JSON.stringify({ role, expiresInHours, note, department, email }),
      }
    ),

  tenantInvites: () => request<TenantInvite[]>("/api/tenant/invites"),

  tenantMailStatus: () =>
    request<{ configured: boolean; available: boolean; message: string }>("/api/tenant/mail-status"),

  revokeTenantInvite: (id: number) =>
    request<void>(`/api/tenant/invites/${id}`, { method: "DELETE" }),

  updateTenantMemberRole: (id: number, tenantRole: string) =>
    request<{ id: number; tenantRole: string }>(`/api/tenant/members/${id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ tenantRole }),
    }),

  removeTenantMember: (id: number) =>
    request<void>(`/api/tenant/members/${id}`, { method: "DELETE" }),

  resetTenantMemberPassword: (id: number, newPassword: string) =>
    request<void>(`/api/tenant/members/${id}/password`, {
      method: "PUT",
      body: JSON.stringify({ newPassword }),
    }),

  transferTenantOwnership: (id: number) =>
    request<{ id: number; tenantRole: string }>(`/api/tenant/members/${id}/transfer-ownership`, {
      method: "POST",
    }),

  leaveTenant: () =>
    request<{ tenantId: number; tenantRole: string }>("/api/tenant/leave", {
      method: "POST",
    }),

  /* ---------------- MCP 工具 ---------------- */
  listMcpTools: () => request<McpTool[]>("/api/mcp/tools"),

  registerMcpTool: (
    data: Pick<McpTool, "name" | "description" | "endpointUrl"> &
      Partial<Pick<McpTool, "method" | "headers" | "timeoutMs" | "inputSchema">>
  ) =>
    request<McpTool>("/api/mcp/tools", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateMcpTool: (
    name: string,
    data: Pick<McpTool, "name" | "description" | "endpointUrl"> &
      Partial<Pick<McpTool, "method" | "headers" | "timeoutMs" | "inputSchema">>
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

  testMcpTool: (name: string, args: Record<string, unknown> = {}, toolTimeoutMs?: number) =>
    request<{ name: string; ok: boolean; result: string }>(
      `/api/mcp/tools/${encodeURIComponent(name)}/test`,
      { method: "POST", body: JSON.stringify({ arguments: args }) },
      { timeoutMs: Math.max(15000, (toolTimeoutMs ?? 10000) + 5000) }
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

  getTraceDetail: (id: number | string) => request<RagTrace>(`/api/traces/${id}`),

  deleteTrace: (id: number | string) => request<void>(`/api/traces/${id}`, { method: "DELETE" }),

  deleteMyTraces: (allTenant = false) =>
    request<{ deleted?: number; allTenant?: boolean } | number | null>(
      `/api/traces${allTenant ? "?allTenant=true" : ""}`,
      { method: "DELETE" }
    ),

  listEvaluations: () => request<RagEval[]>("/api/evaluations"),

  saveEvaluation: (data: {
    kbId: number | null;
    query: string;
    topK: number;
    annotations: EvalAnnotation[];
    precisionK: number | null;
    mrr: number | null;
    retrievedChunkIds?: number[];
  }) => request<RagEval>("/api/evaluations", { method: "POST", body: JSON.stringify(data) }),

  updateEvaluation: (
    id: number,
    data: {
      query?: string;
      topK?: number;
      annotations?: EvalAnnotation[];
      precisionK?: number | null;
      mrr?: number | null;
      retrievedChunkIds?: number[];
    }
  ) => request<RagEval>(`/api/evaluations/${id}`, { method: "PUT", body: JSON.stringify(data) }),

  deleteEvaluation: (id: number) => request<void>(`/api/evaluations/${id}`, { method: "DELETE" }),

  runEvalBatch: (data: {
    name: string;
    kbId: number;
    topK: number;
    items: Array<{ query: string; expectedChunkIds: number[] }>;
  }) => request<EvalBatch & { staleExpectedChunkIds?: number[]; staleExpectedCount?: number }>(
    "/api/evaluations/batch",
    { method: "POST", body: JSON.stringify(data) }
  ),

  listEvalBatches: () => request<EvalBatch[]>("/api/evaluations/batches"),

  getEvalBatch: (id: number) => request<EvalBatch>(`/api/evaluations/batches/${id}`),

  deleteEvalBatch: (id: number) =>
    request<void>(`/api/evaluations/batches/${id}`, { method: "DELETE" }),

  compareEvalBatches: (left: number, right: number) =>
    request<{
      left: EvalBatch;
      right: EvalBatch;
      precisionDelta: number;
      mrrDelta: number;
      baselineId: number;
      compareId: number;
      items: EvalBatchCompareItem[];
    }>(`/api/evaluations/batches/compare?left=${left}&right=${right}`),

  /* ---------------- 开放 API Key（M-12） ---------------- */
  listApiKeys: () => request<ApiKeyItem[]>("/api/keys"),

  createApiKey: (name: string, options?: { scopes?: string[]; expiresInDays?: number | null }) =>
    request<{ id: number; name: string; apiKey: string; scopes?: string[]; expiresAt?: string | null }>(
      "/api/keys",
      {
        method: "POST",
        body: JSON.stringify({
          name,
          ...(options?.scopes ? { scopes: options.scopes } : {}),
          ...(options && "expiresInDays" in options ? { expiresInDays: options.expiresInDays } : {}),
        }),
      }
    ),

  revokeApiKey: (id: number) => request<void>(`/api/keys/${id}`, { method: "DELETE" }),

  /** 永久删除已吊销的 Key（P2-19） */
  purgeApiKey: (id: number) => request<void>(`/api/keys/${id}/purge`, { method: "DELETE" }),
};

/** 下载/预览原文档：携带鉴权头获取 Blob（header 模式下 <a href> 无法带 Token） */
export async function fetchDocumentBlob(kbId: number, docId: number, download = false): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (getAuthMode() === "header") {
    const token = getLegacyToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(
    `${API_BASE}/api/kb/${kbId}/documents/${docId}/file?download=${download ? "true" : "false"}`,
    { headers, credentials: "include" }
  );
  if (!res.ok) {
    let message = `获取原文档失败 (${res.status})`;
    try {
      const parsed = JSON.parse(await res.text());
      if (parsed?.message) message = parsed.message;
    } catch {
      // keep fallback
    }
    throw new Error(message);
  }
  return res.blob();
}

export async function streamChat(
  kbId: number | null,
  question: string,
  callbacks: {
    onCitations: (citations: Citation[]) => void;
    onToken: (text: string) => void;
    onToolCall?: (toolCall: ToolCallEvent) => void;
    /** 正常结束；messageId 为本次落库的助手消息 ID（无会话/空回答时为 -1），用于反馈定位 */
    onDone: (payload?: { messageId?: number }) => void;
    onError: (err: string) => void;
    onStatusMessage?: (msg: string) => void;
    /** 检索元信息：阈值 / 概览模式 / 命中数 */
    onMeta?: (meta: {
      minScore: number;
      effectiveMinScore?: number;
      mode: string;
      citedCount: number;
      nearMissCount?: number;
      lexicalFallback?: boolean;
    }) => void;
  },
  signal?: AbortSignal,
  conversationId?: number | null,
  topK?: number,
  carryHistory?: boolean,
  /** 重试/重新生成时传 false：后端不再重复落库用户消息（严重 #4） */
  persistUserMessage?: boolean,
  /** 本次请求的相关性阈值：0 会原样传给后端 */
  minScore?: number | null,
  /** 本次会话临时禁用的工具名列表（仅影响本次调用） */
  disabledTools?: string[],
  extraOptions?: { onStatusMessage?: (msg: string) => void }
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (getAuthMode() === "header") {
    const token = getLegacyToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }

  const body = JSON.stringify({
    kbId,
    question,
    conversationId: conversationId ?? undefined,
    topK: topK ?? undefined,
    carryHistory: carryHistory ?? undefined,
    persistUserMessage: persistUserMessage === false ? false : undefined,
    ...(minScore !== undefined && minScore !== null ? { minScore } : {}),
    disabledTools: disabledTools && disabledTools.length > 0 ? disabledTools : undefined,
  });

  let res: Response | null = null;
  let rateRetried = false;
  while (true) {
    try {
      res = await fetch(`${API_BASE}/api/chat/stream`, {
        method: "POST",
        headers,
        credentials: "include",
        body,
        signal,
      });
    } catch (err) {
      if (signal?.aborted || (err as Error)?.name === "AbortError") throw err;
      callbacks.onError(STREAM_WAKE_MESSAGE);
      return;
    }

    if (res.status === 429 && !rateRetried) {
      rateRetried = true;
      const rawSec = parseRetryAfterSec(res.headers.get("Retry-After"), 2);
      const waitSec = Math.min(30, Math.max(0.5, rawSec));
      const displaySec = Math.max(1, Math.ceil(rawSec));
      const notice = `AI 请求繁忙，服务端建议 ${displaySec} 秒后恢复，正在自动重试…`;
      callbacks.onStatusMessage?.(notice);
      extraOptions?.onStatusMessage?.(notice);
      pushRateLimitRetry(waitSec, true);
      await res.body?.cancel().catch(() => undefined);
      try {
        await sleep(waitSec * 1000, signal ?? undefined);
      } catch {
        throw new DOMException("Aborted", "AbortError");
      }
      continue;
    }
    break;
  }

  if (!res) return;

  if (res.status === 401 && typeof window !== "undefined") {
    clearLocalCredentials();
    window.dispatchEvent(new Event("nexusrag:unauthorized"));
  }

  if (!res.ok || !res.body) {
    const error = await parseErrorResponse(res);
    if (error.status === 429) {
      const sec = error.retryAfterSec ?? parseRetryAfterSec(res.headers.get("Retry-After"), 2);
      pushRateLimitRetry(Math.min(30, Math.max(1, sec)), false);
    }
    callbacks.onError(error.message || `无法连接流式问答服务 (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let doneCalled = false;
  let receivedToken = false;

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
    } else if (eventName === "meta") {
      callbacks.onMeta?.(JSON.parse(dataStr));
    } else if (eventName === "tool_call") {
      callbacks.onToolCall?.(JSON.parse(dataStr));
    } else if (eventName === "error") {
      const parsed = JSON.parse(dataStr);
      callbacks.onError(friendlyModelMessage(parsed.message || "服务暂时不可用，请稍后重试"));
      doneCalled = true;
    } else if (eventName === "token") {
      const parsed = JSON.parse(dataStr);
      if (parsed.text) receivedToken = true;
      callbacks.onToken(parsed.text || "");
    } else if (eventName === "done") {
      doneCalled = true;
      let donePayload: { messageId?: number } | undefined;
      try {
        const parsed = JSON.parse(dataStr);
        if (parsed && typeof parsed === "object" && "messageId" in parsed) {
          donePayload = { messageId: Number(parsed.messageId) };
        }
      } catch {
        // 旧格式 [DONE]
      }
      callbacks.onDone(donePayload);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop() || "";
      for (const rawEvent of events) dispatchEventBlock(rawEvent);
      if (doneCalled) break;
    }
    if (buffer.trim() && !doneCalled) dispatchEventBlock(buffer);
    if (!doneCalled) callbacks.onDone();
  } catch (err) {
    if (signal?.aborted || (err as Error)?.name === "AbortError") throw err;
    if (!doneCalled) {
      callbacks.onError(
        receivedToken
          ? "连接中断，已保留当前输出；服务端可能已完成保存，请稍后重试或刷新确认"
          : STREAM_WAKE_MESSAGE
      );
    }
  }
}
