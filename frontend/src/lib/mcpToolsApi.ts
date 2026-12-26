import { invalidateApiCache, request } from "./api";
import type { McpTool } from "./api";

export type McpTransport = "http" | "streamable_http" | "sse" | "stdio";

/** api.ts 的 McpTool 不含 v2.10.0 扩展字段，且 headers 运行时可能是 JSON 字符串 */
export type McpToolExtended = Omit<McpTool, "headers" | "inputSchema"> & {
  transport?: McpTransport;
  remoteToolName?: string | null;
  command?: string | null;
  args?: string[] | null;
  inputSchema?: string | Record<string, unknown> | null;
  headers?: Record<string, string> | string | null;
};

export interface McpToolSavePayload {
  name: string;
  description: string;
  endpointUrl: string;
  method: string;
  headers?: Record<string, string>;
  timeoutMs: number;
  inputSchema?: string;
  transport?: McpTransport;
  remoteToolName?: string | null;
  command?: string | null;
  args?: string[] | null;
}

export interface DiscoveredMcpTool {
  name: string;
  description?: string;
  inputSchema?: string | Record<string, unknown> | null;
}

export interface McpDiscoverResponse {
  tools: DiscoveredMcpTool[];
  serverInfo?: Record<string, unknown> | null;
}

export interface McpImportResponse {
  imported: number;
  tools?: McpToolExtended[];
}

export const MCP_WRITE_TIMEOUT_MS = 45_000;
const MCP_LIST_TIMEOUT_MS = 20_000;

export function listMcpToolsExtended(): Promise<McpToolExtended[]> {
  return request<McpToolExtended[]>("/api/mcp/tools", { method: "GET" }, { timeoutMs: MCP_LIST_TIMEOUT_MS });
}

/** 绕过 api.ts 对 /api/mcp/tools 的 20s TTL 缓存与在途请求合并，用于保存超时后的真实核对 */
export async function fetchMcpToolsFresh(): Promise<McpToolExtended[]> {
  invalidateApiCache("/api/mcp/tools");
  const list = await request<McpToolExtended[]>(
    `/api/mcp/tools?_fresh=${Date.now()}`,
    { method: "GET", cache: "no-store" },
    { timeoutMs: MCP_LIST_TIMEOUT_MS }
  );
  invalidateApiCache("/api/mcp/tools");
  return Array.isArray(list) ? list : [];
}

export function registerMcpToolExtended(
  data: McpToolSavePayload,
  timeoutMs = MCP_WRITE_TIMEOUT_MS
): Promise<McpToolExtended> {
  return request<McpToolExtended>(
    "/api/mcp/tools",
    { method: "POST", body: JSON.stringify(data) },
    { timeoutMs }
  );
}

export function updateMcpToolExtended(
  name: string,
  data: McpToolSavePayload,
  timeoutMs = MCP_WRITE_TIMEOUT_MS
): Promise<McpToolExtended> {
  return request<McpToolExtended>(
    `/api/mcp/tools/${encodeURIComponent(name)}`,
    { method: "PUT", body: JSON.stringify(data) },
    { timeoutMs }
  );
}

export function discoverMcpTools(data: {
  endpointUrl: string;
  transport?: McpTransport;
  headers?: Record<string, string>;
  timeoutMs?: number;
}): Promise<McpDiscoverResponse> {
  const timeoutMs = Math.min(90_000, Math.max(25_000, (data.timeoutMs ?? 15_000) + 15_000));
  return request<McpDiscoverResponse>(
    "/api/mcp/discover",
    { method: "POST", body: JSON.stringify(data) },
    { timeoutMs }
  );
}

export function importMcpTools(data: {
  endpointUrl: string;
  transport?: McpTransport;
  headers?: Record<string, string>;
  timeoutMs?: number;
  tools: DiscoveredMcpTool[];
  overwrite?: boolean;
}): Promise<McpImportResponse> {
  return request<McpImportResponse>(
    "/api/mcp/import",
    { method: "POST", body: JSON.stringify(data) },
    { timeoutMs: 60_000 }
  );
}

/** headers 兼容 JSON 字符串或对象两种后端返回形态 */
export function parseMcpHeaders(
  headers?: Record<string, string> | string | null
): Record<string, string> | undefined {
  let obj: unknown = headers;
  if (typeof headers === "string") {
    if (!headers.trim()) return undefined;
    try {
      obj = JSON.parse(headers);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === "string" && k) result[k] = v;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function schemaToText(schema: unknown): string {
  if (schema == null) return "";
  if (typeof schema === "string") return schema.trim();
  if (typeof schema === "object") {
    try {
      return JSON.stringify(schema);
    } catch {
      return "";
    }
  }
  return "";
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

function normalizeSchemaForCompare(raw: unknown): string {
  const text = schemaToText(raw);
  if (!text) return "";
  try {
    return JSON.stringify(canonicalize(JSON.parse(text)));
  } catch {
    return text;
  }
}

function normalizeHeadersForCompare(headers?: Record<string, string> | string | null): string {
  const obj = parseMcpHeaders(headers) ?? {};
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(obj).sort()) sorted[key] = obj[key];
  return JSON.stringify(sorted);
}

/** 判断服务端拉取到的工具是否已生效为表单提交的配置（超时/502 后核对用） */
export function mcpToolMatchesPayload(
  tool: McpToolExtended,
  payload: McpToolSavePayload
): boolean {
  if ((tool.endpointUrl || "") !== payload.endpointUrl) return false;
  if ((tool.description || "") !== (payload.description || "")) return false;
  if ((tool.method || "POST").toUpperCase() !== (payload.method || "POST").toUpperCase()) return false;
  if (Number(tool.timeoutMs ?? 10000) !== Number(payload.timeoutMs)) return false;
  if (normalizeHeadersForCompare(tool.headers) !== normalizeHeadersForCompare(payload.headers)) return false;
  if (normalizeSchemaForCompare(tool.inputSchema) !== normalizeSchemaForCompare(payload.inputSchema)) return false;
  if ((tool.transport || "http") !== (payload.transport || "http")) return false;

  const expectedRemote = payload.remoteToolName?.trim() || "";
  const actualRemote = tool.remoteToolName?.trim() || "";
  if (expectedRemote) {
    if (actualRemote !== expectedRemote) return false;
  } else if (actualRemote && actualRemote !== tool.name) {
    return false;
  }

  if ((payload.transport || "http") === "stdio") {
    if (payload.command && (tool.command || "") !== payload.command) return false;
    if (payload.args && (tool.args ?? []).join("\u0000") !== payload.args.join("\u0000")) return false;
  }
  return true;
}
