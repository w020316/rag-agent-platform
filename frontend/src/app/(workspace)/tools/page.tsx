"use client";

import React, { useEffect, useState } from "react";
import { Activity, Download, Menu, Pencil, Plus, Power, RefreshCw, Trash2, Wrench } from "lucide-react";
import { api } from "../../../lib/api";
import {
  DiscoveredMcpTool,
  discoverMcpTools,
  fetchMcpToolsFresh,
  importMcpTools,
  listMcpToolsExtended,
  McpToolExtended,
  McpToolSavePayload,
  McpTransport,
  mcpToolMatchesPayload,
  parseMcpHeaders,
  registerMcpToolExtended,
  schemaToText,
  updateMcpToolExtended,
} from "../../../lib/mcpToolsApi";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AsyncListState } from "../../../components/AsyncListState";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

const EXAMPLE_SCHEMA = JSON.stringify(
  {
    type: "object",
    properties: {
      city: { type: "string", description: "城市名称" },
      limit: { type: "integer", description: "返回条数" },
    },
    required: ["city"],
  },
  null,
  2
);

function headersToText(headers?: Record<string, string> | string | null): string {
  const parsed = parseMcpHeaders(headers);
  if (!parsed) return "";
  return Object.entries(parsed)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function sampleValue(key: string, def: Record<string, unknown>): unknown {
  if (def.default !== undefined) return def.default;
  if (Array.isArray(def.enum) && def.enum.length > 0) return def.enum[0];
  if (Array.isArray(def.examples) && def.examples.length > 0) return def.examples[0];
  const type = (def.type as string) ?? "string";
  if (type === "number" || type === "integer") return def.minimum != null ? Number(def.minimum) : 1;
  if (type === "boolean") return true;
  if (type === "array") {
    const itemDef = (def.items && typeof def.items === "object" ? def.items : {}) as Record<string, unknown>;
    return [sampleValue(key, itemDef)];
  }
  if (type === "object") {
    const nestedProps = def.properties;
    if (nestedProps && typeof nestedProps === "object") {
      const result: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(nestedProps as Record<string, unknown>)) {
        result[k] = sampleValue(k, (v && typeof v === "object" ? v : {}) as Record<string, unknown>);
      }
      return result;
    }
    return {};
  }
  const desc = typeof def.description === "string" ? def.description.trim() : "";
  const combined = `${key} ${desc}`.toLowerCase();
  if (/city|城市/.test(combined)) return "北京";
  if (/date|日期|时间/.test(combined)) return new Date().toISOString().slice(0, 10);
  if (/email|邮箱/.test(combined)) return "user@example.com";
  if (/url|link|链接|地址/.test(combined)) return "https://example.com";
  if (/keyword|query|搜索|关键词|问题/.test(combined)) return desc ? desc.replace(/^(查询|搜索|输入|要搜索的)?/, "").slice(0, 20) || "示例查询" : "示例查询";
  if (/phone|手机|电话/.test(combined)) return "13800000000";
  if (/count|数量|limit|条数/.test(combined)) return "5";
  return desc || key || "示例值";
}

/** 根据参数 Schema 生成示例 arguments JSON（缺失功能 #2：试运行不再固定发送空 {}） */
function sampleArgsFromSchema(schemaText?: string | null): string {
  if (!schemaText) return "{}";
  try {
    const schema = JSON.parse(schemaText);
    const props = schema?.properties;
    if (!props || typeof props !== "object") return "{}";
    const sample: Record<string, unknown> = {};
    for (const [key, def] of Object.entries<Record<string, unknown>>(props)) {
      sample[key] = sampleValue(key, def || {});
    }
    return JSON.stringify(sample, null, 2);
  } catch {
    return "{}";
  }
}

function textToHeaders(text: string): Record<string, string> | undefined {
  const result: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const sep = trimmed.indexOf(":");
    if (sep <= 0) continue;
    const key = trimmed.slice(0, sep).trim();
    const value = trimmed.slice(sep + 1).trim();
    if (key && value) result[key] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function formatHeadersObject(headers?: Record<string, string>): string {
  if (!headers) return "";
  const sorted: Record<string, string> = {};
  for (const k of Object.keys(headers).sort()) sorted[k] = headers[k];
  return JSON.stringify(sorted);
}

function parseCommandArgs(raw: string): string[] | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // fall through to whitespace split
    }
  }
  return text.split(/\s+/).filter(Boolean);
}

/** 仅超时、网关 502/503/504、网络中断等结果不确定的错误触发服务端核对；409/400 校验冲突直接走表单错误 */
function isUncertainSaveError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const timedOut = (err as { timeout?: boolean })?.timeout;
  if (timedOut || status === 408 || status === 502 || status === 503 || status === 504) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /timeout|timed out|超时|连接中断|唤醒|HTTP 50[234]|\b50[234]\b|failed to fetch|networkerror|网络异常/i.test(msg);
}

export default function McpToolsPage() {
  const { darkMode, language, tenantRole, setSidebarOpen, showToast } = useWorkspaceStore();
  const isViewer = tenantRole === "VIEWER";
  const isEn = language === "en";
  const t = (zh: string, en: string) => (isEn ? en : zh);

  // 列表状态与表单提交状态严格分离：error 只允许由 loadTools 设置
  const [tools, setTools] = useState<McpToolExtended[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [transport, setTransport] = useState<McpTransport>("http");
  const [remoteToolName, setRemoteToolName] = useState("");
  const [command, setCommand] = useState("");
  const [commandArgs, setCommandArgs] = useState("");
  const [method, setMethod] = useState("POST");
  const [headersText, setHeadersText] = useState("");
  const [timeoutMs, setTimeoutMs] = useState(10000);
  const [inputSchema, setInputSchema] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  /** 正在编辑的工具名（P2-7）：为空表示新建 */
  const [editingName, setEditingName] = useState<string | null>(null);
  /** 保存超时/502 且核对未确认时保留，展示「立即刷新核对」入口 */
  const [unconfirmedSave, setUnconfirmedSave] = useState<{
    toolName: string;
    payload: McpToolSavePayload;
  } | null>(null);
  const [rechecking, setRechecking] = useState(false);

  // tools/list 自动发现与批量导入（MF-3）
  const [discovering, setDiscovering] = useState(false);
  const [discoverResult, setDiscoverResult] = useState<{
    tools: DiscoveredMcpTool[];
    serverInfo?: Record<string, unknown> | null;
  } | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [selectedDiscovered, setSelectedDiscovered] = useState<string[]>([]);
  const [importOverwrite, setImportOverwrite] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const [togglingName, setTogglingName] = useState<string | null>(null);
  const [testingName, setTestingName] = useState<string | null>(null);
  const [testArgs, setTestArgs] = useState("{}");
  const [testArgsFor, setTestArgsFor] = useState<string | null>(null);
  const [schemaSamplePreview, setSchemaSamplePreview] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    name: string;
    ok: boolean;
    result: string;
    elapsedMs: number;
    at: string;
  } | null>(null);
  const [copiedTest, setCopiedTest] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  async function loadTools() {
    setLoading(true);
    setListError(null);
    try {
      const list = await listMcpToolsExtended();
      setTools(Array.isArray(list) ? list : []);
    } catch (err) {
      setListError(err instanceof Error ? err.message : t("加载 MCP 工具列表失败", "Failed to load MCP tools"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTools();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 校验表单基础字段；返回 null 表示失败（已设置 formError），否则返回可提交 payload */
  function buildValidatedPayload(): McpToolSavePayload | null {
    const trimmedName = name.trim();
    const trimmedUrl = endpointUrl.trim();
    const trimmedCommand = command.trim();
    if (!trimmedName) {
      setFormError(t("请填写工具名称", "Please enter a tool name"));
      return null;
    }
    if (transport === "stdio") {
      if (!trimmedCommand) {
        setFormError(t("stdio 传输方式需填写本地启动命令 command", "stdio transport requires a command to launch"));
        return null;
      }
    } else {
      if (!trimmedUrl) {
        setFormError(t("请填写工具端点 URL", "Please enter the tool endpoint URL"));
        return null;
      }
      if (!/^https?:\/\/.+/.test(trimmedUrl)) {
        setFormError(t("端点 URL 必须以 http:// 或 https:// 开头", "Endpoint URL must start with http:// or https://"));
        return null;
      }
    }
    const headerLines = headersText.trim();
    if (headerLines && headerLines.split("\n").some((l) => l.trim() && !l.includes(":"))) {
      setFormError(t("请求头格式不正确：每行应为「Key: Value」", "Invalid headers: each line must be in 'Key: Value' format"));
      return null;
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) {
      setFormError(
        t(
          `调用超时需在 1000 到 60000 毫秒之间，当前值：${Number.isFinite(timeoutMs) ? timeoutMs : "无效"}`,
          `Timeout must be between 1000 and 60000 ms, got: ${Number.isFinite(timeoutMs) ? timeoutMs : "invalid"}`
        )
      );
      return null;
    }
    let schemaPayload: string | undefined;
    const schemaText = inputSchema.trim();
    if (schemaText) {
      try {
        const parsed = JSON.parse(schemaText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setFormError(t("参数 Schema 必须是 JSON 对象（JSON Schema 格式）", "Input Schema must be a JSON object (JSON Schema)"));
          return null;
        }
        schemaPayload = JSON.stringify(parsed);
      } catch {
        setFormError(t("参数 Schema 不是合法的 JSON，请检查格式", "Input Schema is not valid JSON; please check syntax"));
        return null;
      }
    }
    setFormError(null);
    return {
      name: trimmedName,
      description: description.trim(),
      // endpoint_url 在库中 NOT NULL：stdio 未单独填 URL 时用命令兜底
      endpointUrl: trimmedUrl || (transport === "stdio" ? trimmedCommand : ""),
      method,
      headers: textToHeaders(headersText),
      timeoutMs,
      inputSchema: schemaPayload,
      transport,
      remoteToolName: remoteToolName.trim() || null,
      ...(transport === "stdio"
        ? { command: trimmedCommand, args: parseCommandArgs(commandArgs) ?? null }
        : { command: null, args: null }),
    };
  }

  /** 核对服务端最新工具是否与本次提交一致；返回 "saved" | "mismatch" | "fetch_failed" */
  async function verifyAgainstServer(
    targetName: string,
    payload: McpToolSavePayload
  ): Promise<"saved" | "mismatch" | "fetch_failed"> {
    try {
      const list = await fetchMcpToolsFresh();
      setTools(list);
      const serverTool = list.find((item) => item.name === targetName);
      if (serverTool && mcpToolMatchesPayload(serverTool, payload)) {
        setUnconfirmedSave(null);
        resetForm();
        showToast(t("已核对：配置已保存生效", "Verified: configuration has been saved and applied"), "success");
        return "saved";
      }
      return "mismatch";
    } catch {
      return "fetch_failed";
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const payload = buildValidatedPayload();
    if (!payload) return;

    setSubmitting(true);
    setUnconfirmedSave(null);
    try {
      if (editingName) {
        const updated = await updateMcpToolExtended(editingName, payload);
        // 立即用服务端返回对象更新本地卡片，再结束保存态允许试运行
        setTools((prev) =>
          prev.map((item) =>
            item.name === editingName
              ? { ...item, ...payload, ...(updated && updated.name ? updated : {}), name: editingName }
              : item
          )
        );
        showToast(t(`工具「${editingName}」已更新`, `Tool "${editingName}" updated`), "success");
        resetForm();
        fetchMcpToolsFresh()
          .then((list) => setTools(list))
          .catch(() => undefined);
      } else {
        const created = await registerMcpToolExtended(payload);
        if (created && created.name) {
          setTools((prev) => {
            const rest = prev.filter((item) => item.name !== created.name);
            return [...rest, created];
          });
        }
        showToast(t(`工具「${created?.name ?? payload.name}」注册成功`, `Tool "${created?.name ?? payload.name}" registered`), "success");
        resetForm();
        fetchMcpToolsFresh()
          .then((list) => setTools(list))
          .catch(() => undefined);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t("保存 MCP 工具失败", "Failed to save MCP tool");
      if (isUncertainSaveError(err)) {
        // P2-5B：写请求超时/502/网络中断，服务端可能已落库，立即主动 GET 核对（绕过缓存）
        const targetName = editingName || payload.name;
        const result = await verifyAgainstServer(targetName, payload);
        if (result !== "saved") {
          const unconfirmedMsg = t(
            "保存结果未确认，服务端可能已更新，请稍后刷新核对",
            "Save result unconfirmed; the server may have been updated. Refresh to verify later."
          );
          setUnconfirmedSave({ toolName: targetName, payload });
          setFormError(unconfirmedMsg);
          showToast(unconfirmedMsg, "info");
        }
      } else {
        // P2-5A：保留名冲突 / SSRF 拒绝等仅提示表单错误，绝不动列表 error/tools
        setFormError(message);
        showToast(message, "error");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecheckUnconfirmed() {
    if (!unconfirmedSave || rechecking) return;
    setRechecking(true);
    try {
      const result = await verifyAgainstServer(unconfirmedSave.toolName, unconfirmedSave.payload);
      if (result === "saved") {
        setFormError(null);
      } else if (result === "mismatch") {
        setUnconfirmedSave(null);
        const msg = t(
          "已刷新列表：服务端当前配置与本次表单提交不一致，请核对后重新保存",
          "List refreshed: server configuration still differs from your submission. Please review and save again."
        );
        setFormError(msg);
        showToast(msg, "info");
      } else {
        showToast(t("核对请求失败，请稍后重试", "Verification request failed; please retry later"), "error");
      }
    } finally {
      setRechecking(false);
    }
  }

  function resetForm() {
    setName("");
    setDescription("");
    setEndpointUrl("");
    setTransport("http");
    setRemoteToolName("");
    setCommand("");
    setCommandArgs("");
    setMethod("POST");
    setHeadersText("");
    setTimeoutMs(10000);
    setInputSchema("");
    setShowForm(false);
    setShowAdvanced(false);
    setEditingName(null);
    setFormError(null);
    setSchemaSamplePreview(null);
  }

  function handleOpenCreate() {
    setEditingName(null);
    setName("");
    setDescription("");
    setEndpointUrl("");
    setTransport("http");
    setRemoteToolName("");
    setCommand("");
    setCommandArgs("");
    setMethod("POST");
    setHeadersText("");
    setTimeoutMs(10000);
    setInputSchema("");
    setFormError(null);
    setShowAdvanced(false);
    setSchemaSamplePreview(null);
    setShowForm(true);
  }

  function handleStartEdit(tool: McpToolExtended) {
    setEditingName(tool.name);
    setName(tool.name);
    setDescription(tool.description || "");
    setEndpointUrl(tool.endpointUrl || "");
    setTransport(tool.transport || "http");
    setRemoteToolName(tool.remoteToolName || "");
    setCommand(tool.command || "");
    setCommandArgs(Array.isArray(tool.args) && tool.args.length > 0 ? JSON.stringify(tool.args) : "");
    setMethod(tool.method || "POST");
    setHeadersText(headersToText(tool.headers));
    setTimeoutMs(tool.timeoutMs ?? 10000);
    const rawSchema = schemaToText(tool.inputSchema);
    setInputSchema(
      rawSchema
        ? (() => {
            try {
              return JSON.stringify(JSON.parse(rawSchema), null, 2);
            } catch {
              return rawSchema;
            }
          })()
        : ""
    );
    setFormError(null);
    setSchemaSamplePreview(null);
    setShowForm(true);
  }

  /** 判断当前打开的编辑表单是否有未保存改动 */
  function hasUnsavedChanges(tool: McpToolExtended): boolean {
    if (editingName !== tool.name) return false;
    const headersNow = formatHeadersObject(textToHeaders(headersText));
    const headersSaved = formatHeadersObject(parseMcpHeaders(tool.headers));
    const schemaNow = inputSchema.trim();
    const schemaSaved = schemaToText(tool.inputSchema);
    const normSchema = (s: string) => {
      if (!s) return "";
      try {
        return JSON.stringify(JSON.parse(s));
      } catch {
        return s;
      }
    };
    return (
      description.trim() !== (tool.description || "") ||
      endpointUrl.trim() !== (tool.endpointUrl || "") ||
      method !== (tool.method || "POST") ||
      timeoutMs !== (tool.timeoutMs ?? 10000) ||
      transport !== (tool.transport || "http") ||
      (remoteToolName.trim() || "") !== (tool.remoteToolName || "") ||
      headersNow !== headersSaved ||
      normSchema(schemaNow) !== normSchema(schemaSaved) ||
      (transport === "stdio" &&
        (command.trim() !== (tool.command || "") ||
          JSON.stringify(parseCommandArgs(commandArgs) ?? []) !== JSON.stringify(tool.args ?? [])))
    );
  }

  function schemaSummaryText(tool: McpToolExtended): string {
    const text = schemaToText(tool.inputSchema);
    if (!text) return "";
    try {
      const parsed = JSON.parse(text);
      const props = parsed && typeof parsed === "object" && parsed.properties && typeof parsed.properties === "object"
        ? Object.keys(parsed.properties)
        : [];
      const reqCount = Array.isArray(parsed?.required) ? parsed.required.length : 0;
      if (props.length > 0) {
        return t(
          `Schema：${props.length} 个参数${reqCount > 0 ? `（${reqCount} 必填）` : ""}`,
          `Schema: ${props.length} param${props.length === 1 ? "" : "s"}${reqCount > 0 ? ` (${reqCount} required)` : ""}`
        );
      }
      return t("已配置参数 Schema", "Schema configured");
    } catch {
      return t("已配置参数 Schema", "Schema configured");
    }
  }

  function transportLabel(value?: McpTransport): string {
    switch (value) {
      case "streamable_http":
        return "Streamable HTTP";
      case "sse":
        return "SSE";
      case "stdio":
        return "stdio";
      default:
        return "HTTP";
    }
  }

  async function handleDiscover() {
    const trimmedUrl = endpointUrl.trim();
    if (!/^https?:\/\/.+/.test(trimmedUrl)) {
      setFormError(t("请先填写合法的 http(s) 端点 URL 后再发现工具", "Enter a valid http(s) endpoint URL before discovering tools"));
      return;
    }
    if (transport === "stdio") {
      setFormError(t("stdio 为本地进程模式，不支持通过 HTTP tools/list 自动发现", "stdio runs a local process and cannot be discovered via HTTP tools/list"));
      return;
    }
    if (headersText.trim() && headersText.split("\n").some((l) => l.trim() && !l.includes(":"))) {
      setFormError(t("请求头格式不正确：每行应为「Key: Value」", "Invalid headers: each line must be in 'Key: Value' format"));
      return;
    }
    setFormError(null);
    setDiscoverError(null);
    setImportFeedback(null);
    setDiscovering(true);
    try {
      const res = await discoverMcpTools({
        endpointUrl: trimmedUrl,
        transport,
        headers: textToHeaders(headersText),
        timeoutMs,
      });
      const list = Array.isArray(res?.tools) ? res.tools.filter((item) => item && item.name) : [];
      setDiscoverResult({ tools: list, serverInfo: res?.serverInfo ?? null });
      setSelectedDiscovered(list.map((item) => item.name));
      setImportOverwrite(false);
      if (list.length === 0) {
        setDiscoverError(t("远端端点返回了 0 个工具（可能不支持 tools/list）", "The remote endpoint returned 0 tools (tools/list may not be supported)"));
      }
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : t("发现远端工具失败", "Failed to discover remote tools"));
    } finally {
      setDiscovering(false);
    }
  }

  async function handleImportSelected() {
    if (!discoverResult) return;
    const chosen = discoverResult.tools.filter((item) => selectedDiscovered.includes(item.name));
    if (chosen.length === 0) {
      showToast(t("请先勾选要导入的工具", "Select at least one tool to import"), "error");
      return;
    }
    setImporting(true);
    setImportFeedback(null);
    setDiscoverError(null);
    try {
      const res = await importMcpTools({
        endpointUrl: endpointUrl.trim(),
        transport,
        headers: textToHeaders(headersText),
        timeoutMs,
        tools: chosen.map((item) => ({
          name: item.name,
          ...(item.description !== undefined ? { description: item.description } : {}),
          ...(item.inputSchema !== undefined && item.inputSchema !== null ? { inputSchema: item.inputSchema } : {}),
        })),
        overwrite: importOverwrite,
      });
      const imported = Number(res?.imported ?? 0);
      const msg = t(`已导入 ${imported} 个工具（已刷新列表）`, `Imported ${imported} tool(s) (list refreshed)`);
      setImportFeedback(msg);
      showToast(msg, "success");
      try {
        const fresh = await fetchMcpToolsFresh();
        setTools(fresh);
      } catch {
        await loadTools();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("批量导入失败", "Bulk import failed");
      setDiscoverError(msg);
      showToast(msg, "error");
    } finally {
      setImporting(false);
    }
  }

  /** 将单个远端工具填入当前表单，便于指定名称/参数微调后单独注册 */
  function fillDiscoveredIntoForm(item: DiscoveredMcpTool) {
    const existingNames = new Set(tools.map((tool) => tool.name));
    const localName = existingNames.has(item.name) && !editingName ? `${item.name}_mcp` : item.name;
    if (!editingName) setName(localName);
    if (item.description) setDescription(item.description);
    if (item.inputSchema != null) {
      const text = schemaToText(item.inputSchema);
      try {
        setInputSchema(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setInputSchema(text);
      }
    }
    setRemoteToolName(item.name);
    setShowAdvanced(true);
    setShowForm(true);
    setDiscoverResult(null);
    showToast(
      t(`已填入工具「${item.name}」配置，确认后点击保存`, `Filled form with "${item.name}"; review and click save`),
      "info"
    );
  }

  function handleGenerateSampleArgs() {
    const text = inputSchema.trim();
    if (text) {
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setFormError(t("参数 Schema 必须是 JSON 对象", "Input Schema must be a JSON object"));
          return;
        }
      } catch {
        setFormError(t("参数 Schema 不是合法的 JSON，无法生成示例参数", "Input Schema is not valid JSON; cannot generate sample arguments"));
        return;
      }
    }
    const generated = sampleArgsFromSchema(text);
    setTestArgs(generated);
    setTestArgsFor(name.trim() || editingName || null);
    setSchemaSamplePreview(generated);
    setFormError(null);
    showToast(t("已生成示例参数并填入试运行框，试运行时可继续编辑", "Sample arguments generated and staged for test run"), "success");
  }

  async function handleToggleEnabled(tool: McpToolExtended) {
    const nextEnabled = tool.enabled === false;
    setTogglingName(tool.name);
    try {
      const updated = await api.toggleMcpTool(tool.name, nextEnabled);
      setTools((prev) =>
        prev.map((t) => (t.name === tool.name ? { ...t, enabled: updated.enabled ?? nextEnabled } : t))
      );
      showToast(t(`工具「${tool.name}」已${nextEnabled ? "启用" : "禁用"}`, `Tool "${tool.name}" ${nextEnabled ? "enabled" : "disabled"}`), "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : t("更新工具状态失败", "Failed to update tool status"), "error");
    } finally {
      setTogglingName(null);
    }
  }

  const savingTargetName = submitting ? editingName || name.trim() || null : null;

  async function handleTest(tool: McpToolExtended) {
    if (savingTargetName === tool.name) {
      showToast(t("保存中，暂不可试运行", "Saving in progress; test run is temporarily unavailable"), "info");
      return;
    }
    if (editingName === tool.name && hasUnsavedChanges(tool)) {
      showToast(
        t("表单有未保存的修改，请先保存或取消修改后再试运行", "There are unsaved form changes. Save or cancel them before testing."),
        "info"
      );
      return;
    }
    if (tool.enabled === false) {
      showToast(t("工具已停用，请先启用后再试运行", "Tool is disabled; enable it before testing"), "error");
      return;
    }
    setTestingName(tool.name);
    let args: Record<string, unknown> = {};
    const savedSchemaText = schemaToText(tool.inputSchema);
    const argsText = testArgsFor === tool.name ? testArgs : sampleArgsFromSchema(savedSchemaText);
    setTestArgs(argsText);
    setTestArgsFor(tool.name);
    if (argsText.trim() && argsText.trim() !== "{}") {
      try {
        const parsed = JSON.parse(argsText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          showToast(t("试运行参数必须是 JSON 对象", "Test arguments must be a JSON object"), "error");
          setTestingName(null);
          return;
        }
        args = parsed;
      } catch {
        showToast(t("试运行参数不是合法的 JSON，请检查格式", "Test arguments are not valid JSON"), "error");
        setTestingName(null);
        return;
      }
    }
    const startedAt = Date.now();
    try {
      const res = await api.testMcpTool(tool.name, args, tool.timeoutMs);
      setTestResult({
        name: tool.name,
        ok: res.ok,
        result: res.result,
        elapsedMs: Date.now() - startedAt,
        at: new Date().toLocaleTimeString(),
      });
      showToast(
        t(`工具「${tool.name}」试运行${res.ok ? "成功" : "失败"}，结果已展示在面板中`, `Test run ${res.ok ? "succeeded" : "failed"} for "${tool.name}"; see result panel`),
        res.ok ? "success" : "error"
      );
    } catch (err) {
      setTestResult({
        name: tool.name,
        ok: false,
        result: err instanceof Error ? err.message : t("试运行请求失败", "Test run request failed"),
        elapsedMs: Date.now() - startedAt,
        at: new Date().toLocaleTimeString(),
      });
      showToast(t(`工具「${tool.name}」试运行失败`, `Test run failed for "${tool.name}"`), "error");
    } finally {
      setTestingName(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const toolName = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteMcpTool(toolName);
      setTools((prev) => prev.filter((t) => t.name !== toolName));
      setTestResult((prev) => (prev && prev.name === toolName ? null : prev));
      setTestArgsFor((prev) => (prev === toolName ? null : prev));
      if (editingName === toolName) resetForm();
      showToast(t(`工具「${toolName}」已注销`, `Tool "${toolName}" unregistered`), "success");
    } catch (err) {
      const message = err instanceof Error ? err.message : t("注销 MCP 工具失败", "Failed to unregister MCP tool");
      // 删除失败不污染列表加载状态，仅 toast 提示
      showToast(message, "error");
    }
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const optionCls = "bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100";

  let liveSchemaError: string | null = null;
  if (inputSchema.trim()) {
    try {
      const parsed = JSON.parse(inputSchema);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        liveSchemaError = t("参数 Schema 必须是 JSON 对象", "Input Schema must be a JSON object");
      }
    } catch {
      liveSchemaError = t("JSON 语法错误：请检查括号、引号与逗号", "JSON syntax error: check brackets, quotes, and commas");
    }
  }

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 ${
        darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900"
      }`}
    >
      <header
        className={`h-14 px-4 md:px-6 border-b backdrop-blur-sm flex items-center justify-between shrink-0 ${headerBg}`}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl hover:bg-slate-500/10 transition-colors"
            aria-label={t("打开侧边栏", "Open sidebar")}
          >
            <Menu className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-sm font-semibold">{t("MCP 工具注册中心", "MCP Tool Registry")}</h1>
            <p className={`text-[11px] ${subtleText}`}>
              {t("管理 Agent 可调用的外部 MCP 工具与 HTTP 端点（按租户隔离）", "Manage external MCP tools and HTTP endpoints callable by the Agent (tenant-scoped)")}
            </p>
          </div>
        </div>
        <button
          onClick={() => {
            if (isViewer) {
              showToast(t("只读成员模式无法注册工具", "Viewer role cannot register tools"), "error");
              return;
            }
            handleOpenCreate();
          }}
          disabled={isViewer}
          title={isViewer ? t("只读成员模式无法注册工具", "Viewer role cannot register tools") : t("注册 MCP 工具", "Register MCP tool")}
          className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>{t("注册工具", "Register Tool")}</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-4xl w-full mx-auto space-y-6">
        {showForm && (
          <form
            onSubmit={handleRegister}
            noValidate
            className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}
          >
            <div className="text-xs font-semibold">
              {editingName
                ? t(`编辑 MCP 工具：${editingName}`, `Edit MCP tool: ${editingName}`)
                : t("注册新 MCP 工具", "Register new MCP tool")}
            </div>
            {formError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]"
              >
                {formError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                id="mcp-name"
                name="mcpName"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (formError) setFormError(null);
                }}
                disabled={!!editingName}
                title={editingName ? t("工具名称不支持修改", "Tool name cannot be changed") : undefined}
                placeholder={t("工具名称（如 weather_query）", "Tool name (e.g. weather_query)")}
                className="px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
              <label className="flex items-center gap-2 text-xs">
                <span className={`shrink-0 ${subtleText}`}>{t("传输方式", "Transport")}</span>
                <select
                  value={transport}
                  onChange={(e) => setTransport(e.target.value as McpTransport)}
                  aria-label={t("传输方式", "Transport")}
                  className="flex-1 px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="http" className={optionCls}>{t("HTTP 单端点包装（GET/POST）", "HTTP single-endpoint wrapper (GET/POST)")}</option>
                  <option value="streamable_http" className={optionCls}>Streamable HTTP MCP</option>
                  <option value="sse" className={optionCls}>SSE（Server-Sent Events）</option>
                  <option value="stdio" className={optionCls}>stdio{t("（受限）", " (restricted)")}</option>
                </select>
              </label>
            </div>

            {transport === "stdio" && (
              <div className="space-y-2 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs">
                <p className="text-amber-700 dark:text-amber-300 leading-relaxed">
                  {t(
                    "需服务端启用且命中命令白名单（MCP_STDIO_ALLOWED_COMMANDS），Render 公网实例通常不可用",
                    "Requires server-side enablement and a whitelisted command (MCP_STDIO_ALLOWED_COMMANDS); usually unavailable on public Render instances"
                  )}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                    placeholder={t("启动命令 command（如 npx）", "Launch command (e.g. npx)")}
                    aria-label="command"
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  />
                  <input
                    value={commandArgs}
                    onChange={(e) => setCommandArgs(e.target.value)}
                    placeholder={t("命令参数 args（空格分隔或 JSON 数组）", "Command args (space-separated or JSON array)")}
                    aria-label="args"
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>
            )}

            {transport !== "http" && transport !== "stdio" && (
              <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                {t(
                  "多工具 MCP 端点建议填写下方「远端工具名」指定实际调用的远端 tool，或使用「发现工具」批量导入。",
                  "For multi-tool MCP endpoints, set Remote tool name below to pick the remote tool to call, or use Discover tools for bulk import."
                )}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <input
                  value={remoteToolName}
                  onChange={(e) => setRemoteToolName(e.target.value)}
                  placeholder={t("远端工具名 remoteToolName（可选）", "Remote tool name (optional)")}
                  aria-label="remoteToolName"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
                <p className={`text-[10px] ${subtleText}`}>
                  {t("多工具端点中指定实际调用的远端工具名，留空则用本地工具名", "Specifies the remote tool to invoke on a multi-tool endpoint; defaults to local tool name")}
                </p>
              </div>
              {transport === "http" ? (
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  aria-label={t("HTTP 方法", "HTTP method")}
                  className="px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] self-start"
                >
                  <option value="POST" className={optionCls}>POST</option>
                  <option value="GET" className={optionCls}>GET</option>
                </select>
              ) : null}
            </div>

            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="mcp-endpoint-url"
                  name="mcpEndpointUrl"
                  value={endpointUrl}
                  onChange={(e) => {
                    setEndpointUrl(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={
                    transport === "stdio"
                      ? t("端点 URL（stdio 模式可留空）", "Endpoint URL (optional for stdio)")
                      : t("端点 URL（如 https://api.example.com/mcp/weather）", "Endpoint URL (e.g. https://api.example.com/mcp/weather)")
                  }
                  className="flex-1 px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
                {transport !== "stdio" && (
                  <button
                    type="button"
                    onClick={() => void handleDiscover()}
                    disabled={discovering || importing || submitting}
                    className="px-3.5 py-2 rounded-xl border border-[#2563EB]/40 text-[#2563EB] hover:bg-[#2563EB]/10 text-xs font-medium whitespace-nowrap disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {discovering ? t("发现中...", "Discovering...") : t("发现工具", "Discover tools")}
                  </button>
                )}
              </div>
              <p className={`text-[11px] ${subtleText}`}>
                {t(
                  "发现工具：连接远端 MCP 端点执行 tools/list 拉取工具清单，可勾选后一键批量导入。",
                  "Discover tools: connects to the remote MCP endpoint via tools/list and lets you bulk-import selected tools."
                )}
              </p>
            </div>

            <input
              id="mcp-description"
              name="mcpDescription"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("工具描述（帮助 Agent 理解何时调用）", "Tool description (helps the Agent decide when to call)")}
              className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
            />

            <div className="space-y-2 p-3 rounded-xl border border-inherit">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className={`text-xs ${subtleText}`}>
                  {t("参数 Schema（JSON Schema，可选）", "Input Schema (JSON Schema, optional)")}
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setInputSchema(EXAMPLE_SCHEMA);
                      if (formError) setFormError(null);
                    }}
                    className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB] hover:text-[#2563EB]"
                  >
                    {t("填入示例 Schema", "Insert example Schema")}
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateSampleArgs}
                    className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#059669] hover:text-[#059669]"
                  >
                    {t("生成示例参数到试运行框", "Generate sample args for test run")}
                  </button>
                </div>
              </div>
              <textarea
                value={inputSchema}
                onChange={(e) => {
                  setInputSchema(e.target.value);
                  if (liveSchemaError) setFormError(null);
                }}
                rows={5}
                placeholder={'{\n  "type": "object",\n  "properties": {\n    "city": { "type": "string", "description": "城市名称" }\n  },\n  "required": ["city"]\n}'}
                aria-invalid={!!liveSchemaError}
                className={`w-full px-3 py-2 text-xs font-mono rounded-xl bg-transparent border focus:outline-none focus:border-[#2563EB] ${
                  liveSchemaError ? "border-[#DC2626]" : "border-slate-300 dark:border-slate-700"
                }`}
              />
              {liveSchemaError && <p className="text-[11px] text-[#DC2626]">{liveSchemaError}</p>}
              {schemaSamplePreview && (
                <div className="text-[11px] space-y-1">
                  <span className={subtleText}>{t("试运行参数预览（已就绪，点试运行后还可修改）", "Staged test arguments (editable after clicking Test)")}</span>
                  <pre data-no-i18n className="text-[11px] font-mono p-2 rounded-lg bg-slate-500/5 border border-inherit overflow-x-auto">{schemaSamplePreview}</pre>
                </div>
              )}
            </div>

            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              {t(
                "命名规则：建议使用字母、数字、下划线命名（避免空格与特殊字符），不要与内置工具 getCurrentTime 同名，以免混淆。",
                "Naming rules: use letters, digits, and underscores (avoid spaces/special characters); do not reuse the built-in name getCurrentTime."
              )}
            </p>
            {transport === "http" && (
              <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                {t(
                  `调用约定：POST 会以 JSON-RPC 2.0 请求体（{"jsonrpc":"2.0","id":...,"method":"tools/call","params":{"name":"工具名","arguments":{...}}}）发送到端点；GET 会将参数作为查询字符串拼接到端点 URL（按 UTF-8 编码）。失败时试运行与问答页会展示 HTTP 状态与上游响应摘要。`,
                  `Call convention: POST sends a JSON-RPC 2.0 tools/call body to the endpoint; GET appends arguments as UTF-8 query parameters. HTTP status and upstream response summaries are shown on test failures.`
                )}
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`text-xs ${subtleText} hover:text-[#2563EB] transition-colors`}
            >
              {showAdvanced
                ? t("收起进阶配置 ▲", "Hide advanced settings ▲")
                : t("进阶配置（请求头 / 超时）▼", "Advanced settings (headers / timeout) ▼")}
            </button>
            {showAdvanced && (
              <div className="space-y-3 p-3 rounded-xl border border-inherit">
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>
                    {t("自定义请求头（每行「Key: Value」，可配置鉴权如 Authorization: Bearer xxx）", "Custom headers (one 'Key: Value' per line, e.g. Authorization: Bearer xxx)")}
                  </span>
                  <textarea
                    value={headersText}
                    onChange={(e) => setHeadersText(e.target.value)}
                    rows={3}
                    placeholder={"X-Api-Key: your-key\nAuthorization: Bearer token"}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  />
                </label>
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>{t("调用超时（毫秒，1000–60000）", "Call timeout (ms, 1000–60000)")}</span>
                  <input
                    type="number"
                    min={1000}
                    max={60000}
                    step={1000}
                    value={timeoutMs}
                    aria-invalid={!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000}
                    onChange={(e) => {
                      setTimeoutMs(Number(e.target.value));
                      if (formError) setFormError(null);
                    }}
                    className={`w-48 px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none tabular-nums ${
                      !Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000
                        ? "border-[#DC2626] focus:border-[#DC2626]"
                        : "border-slate-300 dark:border-slate-700 focus:border-[#2563EB]"
                    }`}
                  />
                  {(!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) && (
                    <span className="block text-[11px] text-[#DC2626]">
                      {t("调用超时需在 1000–60000 毫秒之间，超出范围将无法保存", "Timeout must be between 1000 and 60000 ms")}
                    </span>
                  )}
                </label>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={resetForm}
                disabled={submitting}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                {t("取消", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {submitting
                  ? editingName
                    ? t("保存中...", "Saving...")
                    : t("注册中...", "Registering...")
                  : editingName
                  ? t("保存修改", "Save changes")
                  : t("确认注册", "Confirm registration")}
              </button>
            </div>
          </form>
        )}

        {unconfirmedSave && (
          <div
            role="status"
            className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="space-y-0.5">
              <div className="font-medium text-amber-700 dark:text-amber-300">
                {t("保存结果未确认，服务端可能已更新，请稍后刷新核对", "Save result unconfirmed; the server may have been updated. Please verify.")}
              </div>
              <div className={`text-[11px] ${subtleText}`}>
                {t(`涉及工具：${unconfirmedSave.toolName}（可先点击试运行确认服务端当前行为）`, `Tool: ${unconfirmedSave.toolName}`)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRecheckUnconfirmed()}
              disabled={rechecking}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? "animate-spin" : ""}`} />
              {rechecking ? t("核对中...", "Checking...") : t("立即刷新核对", "Refresh & verify now")}
            </button>
          </div>
        )}

        <div className="space-y-2.5">
          <h2 className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            {t(`已注册工具 (${tools.length})`, `Registered tools (${tools.length})`)}
          </h2>
          <AsyncListState
            loading={loading}
            error={listError}
            hasData={tools.length > 0}
            isEmpty={tools.length === 0}
            onRetry={() => void loadTools()}
            emptyNode={
              <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
                {isViewer
                  ? t("暂无已注册的 MCP 工具（只读成员模式无法注册工具）。工具按租户隔离，仅本租户可见。", "No registered MCP tools (viewer role cannot register). Tools are isolated per tenant.")
                  : t("暂无已注册的 MCP 工具，点击右上角「注册工具」添加。工具按租户隔离，仅本租户可见。", "No registered MCP tools yet. Click Register Tool above to add one. Tools are isolated per tenant.")}
              </div>
            }
          >
            <div className="space-y-2.5">
              {tools.map((tool) => {
                const isSavingThis = savingTargetName === tool.name;
                const dirtyThis = hasUnsavedChanges(tool);
                const parsedHeaders = parseMcpHeaders(tool.headers);
                const headerCount = parsedHeaders ? Object.keys(parsedHeaders).length : 0;
                return (
                  <div
                    key={tool.name}
                    className={`p-4 rounded-2xl border flex items-start justify-between gap-4 ${cardBg}`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#2563EB]/12 text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
                        <Wrench className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold truncate">{tool.name}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              tool.enabled === false
                                ? "bg-slate-500/15 text-slate-400"
                                : "bg-[#059669]/15 text-[#059669]"
                            }`}
                          >
                            {tool.enabled === false ? t("已禁用", "Disabled") : t("启用中", "Enabled")}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-500/12 text-slate-500 dark:text-slate-300">
                            {transportLabel(tool.transport)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#2563EB]/12 text-[#2563EB]">
                            {tool.method || "POST"}
                          </span>
                          {tool.timeoutMs != null && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] ${subtleText} border border-inherit`}>
                              {t(`${tool.timeoutMs / 1000}s 超时`, `${tool.timeoutMs / 1000}s timeout`)}
                            </span>
                          )}
                          {headerCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#D97706]/12 text-[#D97706]">
                              {t(`${headerCount} 个自定义头`, `${headerCount} custom headers`)}
                            </span>
                          )}
                          {schemaToText(tool.inputSchema) && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] bg-[#059669]/12 text-[#059669] cursor-help"
                              title={schemaToText(tool.inputSchema)}
                            >
                              {schemaSummaryText(tool)}
                            </span>
                          )}
                        </div>
                        {tool.remoteToolName && (
                          <p className={`text-[11px] ${subtleText}`}>
                            {t(`远端工具名：${tool.remoteToolName}`, `Remote tool: ${tool.remoteToolName}`)}
                          </p>
                        )}
                        {tool.transport === "stdio" && tool.command && (
                          <p className={`text-[11px] font-mono truncate ${subtleText}`} data-no-i18n>
                            {tool.command} {(tool.args ?? []).join(" ")}
                          </p>
                        )}
                        {tool.description && (
                          <p className={`text-xs ${subtleText}`}>{tool.description}</p>
                        )}
                        {tool.endpointUrl && (
                          <p className={`text-[11px] font-mono truncate ${subtleText}`}>
                            {tool.endpointUrl}
                          </p>
                        )}
                        {isSavingThis && (
                          <p className="text-[11px] text-[#2563EB]">{t("保存中，暂不可试运行", "Saving in progress; test run is temporarily unavailable")}</p>
                        )}
                        {!isSavingThis && dirtyThis && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-400">{t("表单有未保存修改，保存后可试运行", "Unsaved form changes; save before testing")}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleEnabled(tool)}
                        disabled={isViewer || togglingName === tool.name || isSavingThis}
                        className={`p-2 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          tool.enabled === false
                            ? "text-slate-400 hover:bg-[#059669]/15 hover:text-[#059669]"
                            : "text-[#059669] hover:bg-slate-500/10"
                        }`}
                        aria-label={t(`${tool.enabled === false ? "启用" : "禁用"}工具 ${tool.name}`, `${tool.enabled === false ? "Enable" : "Disable"} tool ${tool.name}`)}
                        title={isViewer ? t("只读成员模式无法启停工具", "Viewer role cannot toggle tools") : tool.enabled === false ? t("启用工具", "Enable tool") : t("禁用工具", "Disable tool")}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTest(tool)}
                        disabled={isViewer || testingName === tool.name || tool.enabled === false || isSavingThis}
                        className="p-2 rounded-lg hover:bg-[#059669]/15 text-slate-400 hover:text-[#059669] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        aria-label={t(`试运行工具 ${tool.name}`, `Test run tool ${tool.name}`)}
                        title={
                          isViewer
                            ? t("只读成员模式无法试运行工具", "Viewer role cannot run tests")
                            : isSavingThis
                            ? t("保存中，暂不可试运行", "Saving in progress; test run is temporarily unavailable")
                            : tool.enabled === false
                            ? t("工具已禁用，启用后可试运行", "Tool disabled; enable it to run tests")
                            : dirtyThis
                            ? t("表单有未保存的修改，请先保存后再试运行", "Unsaved form changes; save before testing")
                            : testingName === tool.name
                            ? t(`正在测试端点，最多等待 ${Math.ceil((tool.timeoutMs ?? 10000) / 1000)} 秒...`, `Testing endpoint, waiting up to ${Math.ceil((tool.timeoutMs ?? 10000) / 1000)}s...`)
                            : t(`试运行 / 健康检查（端点超时 ${Math.ceil((tool.timeoutMs ?? 10000) / 1000)} 秒）`, `Test run / health check (endpoint timeout ${Math.ceil((tool.timeoutMs ?? 10000) / 1000)}s)`)
                        }
                      >
                        <Activity
                          className={`w-4 h-4 ${testingName === tool.name ? "animate-pulse" : ""}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEdit(tool)}
                        disabled={isViewer || isSavingThis}
                        className="p-2 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        aria-label={t(`编辑工具 ${tool.name}`, `Edit tool ${tool.name}`)}
                        title={isViewer ? t("只读成员模式无法编辑工具", "Viewer role cannot edit tools") : t("编辑工具", "Edit tool")}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(tool.name)}
                        disabled={isViewer || isSavingThis}
                        className="p-2 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        aria-label={t(`注销工具 ${tool.name}`, `Unregister tool ${tool.name}`)}
                        title={isViewer ? t("只读成员模式无法注销工具", "Viewer role cannot unregister tools") : t("注销工具", "Unregister tool")}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </AsyncListState>
        </div>
      </div>

      {/* 远端 tools/list 自动发现结果弹窗 */}
      {discoverResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => !importing && setDiscoverResult(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("发现远端工具", "Discovered remote tools")}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border shadow-2xl p-5 space-y-3 ${cardBg}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">{t("远端工具发现结果（tools/list）", "Remote tools/list discovery results")}</h3>
                <p className={`text-[11px] mt-0.5 break-all ${subtleText}`}>
                  {endpointUrl}
                  {discoverResult.serverInfo && ` · serverInfo: ${JSON.stringify(discoverResult.serverInfo).slice(0, 140)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !importing && setDiscoverResult(null)}
                disabled={importing}
                className="text-xs opacity-70 hover:opacity-100 disabled:opacity-40"
                aria-label={t("关闭", "Close")}
              >
                ✕
              </button>
            </div>

            {discoverError && (
              <div role="alert" className="p-2.5 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
                {discoverError}
              </div>
            )}
            {importFeedback && (
              <div role="status" className="p-2.5 rounded-xl bg-[#059669]/12 border border-[#059669]/30 text-xs text-[#059669] font-medium">
                {importFeedback}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={discoverResult.tools.length > 0 && selectedDiscovered.length === discoverResult.tools.length}
                  onChange={(e) =>
                    setSelectedDiscovered(e.target.checked ? discoverResult.tools.map((item) => item.name) : [])
                  }
                  className="accent-[#2563EB]"
                />
                {t(`全选（已选 ${selectedDiscovered.length}/${discoverResult.tools.length}）`, `Select all (${selectedDiscovered.length}/${discoverResult.tools.length} selected)`)}
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importOverwrite}
                  onChange={(e) => setImportOverwrite(e.target.checked)}
                  className="accent-[#2563EB]"
                />
                {t("覆盖同名已注册工具", "Overwrite tools with the same name")}
              </label>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 min-h-[120px]">
              {discoverResult.tools.map((item) => {
                const schemaText = schemaToText(item.inputSchema);
                let propCount = 0;
                if (schemaText) {
                  try {
                    const parsed = JSON.parse(schemaText);
                    if (parsed?.properties && typeof parsed.properties === "object") propCount = Object.keys(parsed.properties).length;
                  } catch {
                    // ignore invalid schema display
                  }
                }
                return (
                  <div key={item.name} className={`p-3 rounded-xl border flex items-start gap-3 ${darkMode ? "border-slate-800" : "border-slate-200"}`}>
                    <input
                      type="checkbox"
                      checked={selectedDiscovered.includes(item.name)}
                      onChange={(e) =>
                        setSelectedDiscovered((prev) =>
                          e.target.checked ? [...prev, item.name] : prev.filter((n) => n !== item.name)
                        )
                      }
                      className="mt-0.5 accent-[#2563EB]"
                      aria-label={item.name}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold font-mono">{item.name}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            schemaText
                              ? "bg-[#059669]/12 text-[#059669]"
                              : "bg-slate-500/15 text-slate-500"
                          }`}
                        >
                          {schemaText
                            ? t(`有 Schema${propCount > 0 ? `（${propCount} 参数）` : ""}`, `Has Schema${propCount > 0 ? ` (${propCount} params)` : ""}`)
                            : t("无 Schema", "No Schema")}
                        </span>
                      </div>
                      {item.description && <p className={`text-[11px] ${subtleText}`}>{item.description}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => fillDiscoveredIntoForm(item)}
                      disabled={isViewer || importing}
                      className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] hover:border-[#2563EB] hover:text-[#2563EB] shrink-0 disabled:opacity-40"
                    >
                      {t("填入表单", "Fill form")}
                    </button>
                  </div>
                );
              })}
              {discoverResult.tools.length === 0 && (
                <p className={`text-xs text-center py-6 ${subtleText}`}>{t("未发现可导入的工具", "No tools discovered")}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={() => setDiscoverResult(null)}
                disabled={importing}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                {t("关闭", "Close")}
              </button>
              <button
                type="button"
                onClick={() => void handleImportSelected()}
                disabled={importing || isViewer || selectedDiscovered.length === 0}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {importing
                  ? t("导入中...", "Importing...")
                  : t(`一键导入所选 (${selectedDiscovered.length})`, `Import selected (${selectedDiscovered.length})`)}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget != null}
        title={t("注销 MCP 工具", "Unregister MCP tool")}
        description={t(`确定要注销工具「${deleteTarget ?? ""}」吗？Agent 将无法再调用该工具。`, `Unregister tool "${deleteTarget ?? ""}"? The Agent will no longer be able to call it.`)}
        confirmLabel={t("注销", "Unregister")}
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {testResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]">
          <div className={`w-full max-w-lg rounded-2xl border shadow-2xl p-5 space-y-3 ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <h3 className="text-sm font-semibold">
                {t(`试运行结果：${testResult.name}`, `Test run result: ${testResult.name}`)}
              </h3>
              <button
                type="button"
                onClick={() => setTestResult(null)}
                className="text-xs opacity-70 hover:opacity-100"
                aria-label={t("关闭试运行结果", "Close test run result")}
              >
                ✕
              </button>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                  testResult.ok
                    ? "bg-[#059669]/15 text-[#059669]"
                    : "bg-[#DC2626]/15 text-[#DC2626]"
                }`}
              >
                {testResult.ok ? "成功 SUCCESS" : "失败 FAILED"}
              </span>
              <span className={`tabular-nums ${subtleText}`}>{t(`耗时 ${testResult.elapsedMs} ms`, `Elapsed ${testResult.elapsedMs} ms`)}</span>
              <span className={`tabular-nums ${subtleText}`}>· {testResult.at}</span>
            </div>
            <label className="text-xs space-y-1 block">
              <span className={subtleText}>{t("试运行参数（JSON 对象，按参数 Schema 预生成示例值，可编辑后重跑）", "Test arguments (JSON object, pre-generated from Schema; edit and re-run)")}</span>
              <textarea
                value={testArgs}
                onChange={(e) => setTestArgs(e.target.value)}
                rows={4}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
            </label>
            <pre className="text-[11px] font-mono whitespace-pre-wrap break-all max-h-72 overflow-y-auto p-3 rounded-xl border border-inherit bg-slate-500/5">
              {testResult.result}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  const tool = tools.find((t) => t.name === testResult.name);
                  if (tool) await handleTest(tool);
                }}
                disabled={testingName === testResult.name || savingTargetName === testResult.name}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
                title={savingTargetName === testResult.name ? t("保存中，暂不可试运行", "Saving in progress; test run is temporarily unavailable") : undefined}
              >
                {testingName === testResult.name ? t("运行中...", "Running...") : t("以当前参数重跑", "Re-run with these arguments")}
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(testResult.result);
                    setCopiedTest(true);
                    setTimeout(() => setCopiedTest(false), 1500);
                  } catch {
                    showToast(t("复制失败，请手动选择文本复制", "Copy failed; please copy manually"), "error");
                  }
                }}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10"
              >
                {copiedTest ? t("已复制", "Copied") : t("复制完整响应", "Copy full response")}
              </button>
              <button
                type="button"
                onClick={() => setTestResult(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white"
              >
                {t("关闭", "Close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
