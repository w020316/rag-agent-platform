"use client";

import React, { useEffect, useState } from "react";
import { Activity, Menu, Pencil, Plus, Power, Trash2, Wrench } from "lucide-react";
import { api, McpTool } from "../../../lib/api";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AsyncListState } from "../../../components/AsyncListState";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

/** 将 headers 对象序列化为 "Key: Value" 行文本，便于编辑 */
function headersToText(headers?: Record<string, string> | null): string {
  if (!headers) return "";
  return Object.entries(headers)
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
  if (/keyword|query|query|搜索|关键词|问题/.test(combined)) return desc ? desc.replace(/^(查询|搜索|输入|要搜索的)?/, "").slice(0, 20) || "示例查询" : "示例查询";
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

export default function McpToolsPage() {
  const { darkMode, tenantRole, setSidebarOpen, showToast } = useWorkspaceStore();
  const isViewer = tenantRole === "VIEWER";

  const [tools, setTools] = useState<McpTool[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [method, setMethod] = useState("POST");
  const [headersText, setHeadersText] = useState("");
  const [timeoutMs, setTimeoutMs] = useState(10000);
  /** 参数 Schema（JSON Schema 格式 JSON 对象文本，缺失功能 #2） */
  const [inputSchema, setInputSchema] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  /** 正在编辑的工具名（P2-7）：为空表示新建 */
  const [editingName, setEditingName] = useState<string | null>(null);
  const [togglingName, setTogglingName] = useState<string | null>(null);
  const [testingName, setTestingName] = useState<string | null>(null);
  /** 试运行入参：按参数 Schema 生成示例值，可编辑后发送 */
  const [testArgs, setTestArgs] = useState("{}");
  const [testArgsFor, setTestArgsFor] = useState<string | null>(null);
  /** 试运行结果面板（中等 #11）：完整响应、耗时与状态可查看/复制，不再只靠转瞬即逝的 toast */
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
    setError(null);
    try {
      const list = await api.listMcpTools();
      setTools(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载 MCP 工具列表失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTools();
  }, []);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    // 显式校验并给出表单内错误提示
    const trimmedName = name.trim();
    const trimmedUrl = endpointUrl.trim();
    if (!trimmedName) {
      setFormError("请填写工具名称");
      return;
    }
    if (!trimmedUrl) {
      setFormError("请填写工具端点 URL");
      return;
    }
    if (!/^https?:\/\/.+/.test(trimmedUrl)) {
      setFormError("端点 URL 必须以 http:// 或 https:// 开头");
      return;
    }
    const headerLines = headersText.trim();
    if (headerLines && headerLines.split("\n").some((l) => l.trim() && !l.includes(":"))) {
      setFormError("请求头格式不正确：每行应为「Key: Value」");
      return;
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) {
      setFormError(`调用超时需在 1000 到 60000 毫秒之间，当前值：${Number.isFinite(timeoutMs) ? timeoutMs : "无效"}`);
      return;
    }
    // 参数 Schema 校验：必须为合法 JSON 对象（JSON Schema）
    let schemaPayload: string | undefined;
    const schemaText = inputSchema.trim();
    if (schemaText) {
      try {
        const parsed = JSON.parse(schemaText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setFormError("参数 Schema 必须是 JSON 对象（JSON Schema 格式）");
          return;
        }
        schemaPayload = JSON.stringify(parsed);
      } catch {
        setFormError("参数 Schema 不是合法的 JSON，请检查格式");
        return;
      }
    }
    setFormError(null);
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name: trimmedName,
        description: description.trim(),
        endpointUrl: trimmedUrl,
        method,
        headers: textToHeaders(headersText),
        timeoutMs,
        inputSchema: schemaPayload,
      };
      // P2-7：编辑模式原地更新，无需注销重建
      if (editingName) {
        await api.updateMcpTool(editingName, payload);
        showToast(`工具「${editingName}」已更新`, "success");
      } else {
        const created = await api.registerMcpTool(payload);
        showToast(`工具「${created?.name ?? trimmedName}」注册成功`, "success");
      }
      // A-4：注册成功后立即刷新列表（以服务端数据为准）
      await loadTools();
      resetForm();
    } catch (err) {
      const message = err instanceof Error ? err.message : "保存 MCP 工具失败";
      setError(message);
      setFormError(message);
      showToast(message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setName("");
    setDescription("");
    setEndpointUrl("");
    setMethod("POST");
    setHeadersText("");
    setTimeoutMs(10000);
    setInputSchema("");
    setShowForm(false);
    setShowAdvanced(false);
    setEditingName(null);
    setFormError(null);
  }

  /** 打开新建表单（清空编辑态） */
  function handleOpenCreate() {
    setEditingName(null);
    setName("");
    setDescription("");
    setEndpointUrl("");
    setMethod("POST");
    setHeadersText("");
    setTimeoutMs(10000);
    setInputSchema("");
    setFormError(null);
    setShowAdvanced(false);
    setShowForm(true);
  }

  /** 进入编辑模式：回填表单（P2-7） */
  function handleStartEdit(tool: McpTool) {
    setEditingName(tool.name);
    setName(tool.name);
    setDescription(tool.description || "");
    setEndpointUrl(tool.endpointUrl || "");
    setMethod(tool.method || "POST");
    setHeadersText(headersToText(tool.headers));
    setTimeoutMs(tool.timeoutMs ?? 10000);
    setInputSchema(
      tool.inputSchema && tool.inputSchema.trim()
        ? (() => {
            try {
              return JSON.stringify(JSON.parse(tool.inputSchema), null, 2);
            } catch {
              return tool.inputSchema;
            }
          })()
        : ""
    );
    setFormError(null);
    setShowForm(true);
  }

  /** 启用 / 禁用工具（P2-7）：禁用后 Agent 不再加载或调用 */
  async function handleToggleEnabled(tool: McpTool) {
    const nextEnabled = tool.enabled === false;
    setTogglingName(tool.name);
    try {
      const updated = await api.toggleMcpTool(tool.name, nextEnabled);
      setTools((prev) =>
        prev.map((t) => (t.name === tool.name ? { ...t, enabled: updated.enabled ?? nextEnabled } : t))
      );
      showToast(`工具「${tool.name}」已${nextEnabled ? "启用" : "禁用"}`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新工具状态失败");
    } finally {
      setTogglingName(null);
    }
  }

  /** M-11：试运行 / 健康检查（结果面板展示完整响应与耗时）；入参按参数 Schema 预生成示例值 */
  async function handleTest(tool: McpTool) {
    if (tool.enabled === false) {
      showToast("工具已停用，请先启用后再试运行", "error");
      return;
    }
    setTestingName(tool.name);
    setError(null);
    // 解析试运行入参：默认按 Schema 生成示例值；用户编辑过的非法 JSON 直接提示
    let args: Record<string, unknown> = {};
    const argsText = testArgsFor === tool.name ? testArgs : sampleArgsFromSchema(tool.inputSchema);
    setTestArgs(argsText);
    setTestArgsFor(tool.name);
    if (argsText.trim() && argsText.trim() !== "{}") {
      try {
        const parsed = JSON.parse(argsText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          showToast("试运行参数必须是 JSON 对象", "error");
          setTestingName(null);
          return;
        }
        args = parsed;
      } catch {
        showToast("试运行参数不是合法的 JSON，请检查格式", "error");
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
      showToast(`工具「${tool.name}」试运行${res.ok ? "成功" : "失败"}，结果已展示在面板中`, res.ok ? "success" : "error");
    } catch (err) {
      setTestResult({
        name: tool.name,
        ok: false,
        result: err instanceof Error ? err.message : "试运行请求失败",
        elapsedMs: Date.now() - startedAt,
        at: new Date().toLocaleTimeString(),
      });
      showToast(`工具「${tool.name}」试运行失败`, "error");
    } finally {
      setTestingName(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const toolName = deleteTarget;
    setDeleteTarget(null);
    setError(null);
    try {
      await api.deleteMcpTool(toolName);
      setTools((prev) => prev.filter((t) => t.name !== toolName));
      setTestResult((prev) => (prev && prev.name === toolName ? null : prev));
      setTestArgsFor((prev) => (prev === toolName ? null : prev));
      if (editingName === toolName) resetForm();
      showToast(`工具「${toolName}」已注销`, "success");
    } catch (err) {
      const message = err instanceof Error ? err.message : "注销 MCP 工具失败";
      setError(message);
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
            aria-label="打开侧边栏"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-sm font-semibold">MCP 工具注册中心</h1>
            <p className={`text-[11px] ${subtleText}`}>
              管理 Agent 可调用的外部 MCP 工具与 HTTP 端点（按租户隔离）
            </p>
          </div>
        </div>
        <button
          onClick={() => {
            if (isViewer) {
              showToast("只读成员模式无法注册工具", "error");
              return;
            }
            handleOpenCreate();
          }}
          disabled={isViewer}
          title={isViewer ? "只读成员模式无法注册工具" : "注册 MCP 工具"}
          className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>注册工具</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-4xl w-full mx-auto space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
            {error}
          </div>
        )}

        {showForm && (
          <form
            onSubmit={handleRegister}
            noValidate
            className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}
          >
            <div className="text-xs font-semibold">
              {editingName ? `编辑 MCP 工具：${editingName}` : "注册新 MCP 工具"}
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
                title={editingName ? "工具名称不支持修改" : undefined}
                placeholder="工具名称（如 weather_query）"
                className="px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              >
                <option value="POST" className="bg-slate-900 text-slate-100">
                  POST
                </option>
                <option value="GET" className="bg-slate-900 text-slate-100">
                  GET
                </option>
              </select>
            </div>
            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              {`命名规则：建议使用字母、数字、下划线命名（避免空格与特殊字符），不要与内置工具 getCurrentTime 同名，以免混淆。`}
            </p>
            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              {`调用约定：POST 会以 JSON-RPC 2.0 请求体（{"jsonrpc":"2.0","id":...,"method":"tools/call","params":{"name":"工具名","arguments":{...}}}）发送到端点；GET 会将参数作为查询字符串拼接到端点 URL（按 UTF-8 编码）。失败时试运行与问答页会展示 HTTP 状态与上游响应摘要。`}
            </p>
            <input
              id="mcp-endpoint-url"
              name="mcpEndpointUrl"
              value={endpointUrl}
              onChange={(e) => {
                setEndpointUrl(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="端点 URL（如 https://api.example.com/mcp/weather）"
              className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
            />
            <input
              id="mcp-description"
              name="mcpDescription"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="工具描述（帮助 Agent 理解何时调用）"
              className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
            />

            {/* M-11：进阶配置（自定义请求头 / 超时） */}
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`text-xs ${subtleText} hover:text-[#2563EB] transition-colors`}
            >
              {showAdvanced ? "收起进阶配置 ▲" : "进阶配置（请求头 / 超时）▼"}
            </button>
            {showAdvanced && (
              <div className="space-y-3 p-3 rounded-xl border border-inherit">
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>
                    参数 Schema（JSON Schema 格式）：描述入参定义，Agent 将据此构造调用参数，试运行也会据此生成示例值
                  </span>
                  <textarea
                    value={inputSchema}
                    onChange={(e) => setInputSchema(e.target.value)}
                    rows={6}
                    placeholder={'{\n  "type": "object",\n  "properties": {\n    "city": { "type": "string", "description": "城市名称" }\n  },\n  "required": ["city"]\n}'}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  />
                </label>
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>
                    自定义请求头（每行「Key: Value」，可配置鉴权如 Authorization: Bearer xxx）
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
                  <span className={subtleText}>调用超时（毫秒，1000–60000）</span>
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
                      调用超时需在 1000–60000 毫秒之间，超出范围将无法保存
                    </span>
                  )}
                </label>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {submitting
                  ? editingName
                    ? "保存中..."
                    : "注册中..."
                  : editingName
                  ? "保存修改"
                  : "确认注册"}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          <h2 className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            {`已注册工具 (${tools.length})`}
          </h2>
          <AsyncListState
            loading={loading}
            error={error}
            hasData={tools.length > 0}
            isEmpty={tools.length === 0}
            onRetry={() => void loadTools()}
            emptyNode={
              <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
                {isViewer
                  ? "暂无已注册的 MCP 工具（只读成员模式无法注册工具）。工具按租户隔离，仅本租户可见。"
                  : "暂无已注册的 MCP 工具，点击右上角「注册工具」添加。工具按租户隔离，仅本租户可见。"}
              </div>
            }
          >
            <div className="space-y-2.5">
              {tools.map((tool) => (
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
                          {tool.enabled === false ? "已禁用" : "启用中"}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#2563EB]/12 text-[#2563EB]">
                          {tool.method || "POST"}
                        </span>
                        {tool.timeoutMs != null && (
                          <span className={`px-1.5 py-0.5 rounded text-[10px] ${subtleText} border border-inherit`}>
                            {tool.timeoutMs / 1000}s 超时
                          </span>
                        )}
                        {tool.headers && Object.keys(tool.headers).length > 0 && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#D97706]/12 text-[#D97706]">
                            {Object.keys(tool.headers).length} 个自定义头
                          </span>
                        )}
                        {tool.inputSchema && tool.inputSchema.trim() && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] bg-[#059669]/12 text-[#059669] cursor-help"
                            title={tool.inputSchema}
                          >
                            已配置参数 Schema
                          </span>
                        )}
                      </div>
                      {tool.description && (
                        <p className={`text-xs ${subtleText}`}>{tool.description}</p>
                      )}
                      <p className={`text-[11px] font-mono truncate ${subtleText}`}>
                        {tool.endpointUrl}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(tool)}
                      disabled={isViewer || togglingName === tool.name}
                      className={`p-2 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        tool.enabled === false
                          ? "text-slate-400 hover:bg-[#059669]/15 hover:text-[#059669]"
                          : "text-[#059669] hover:bg-slate-500/10"
                      }`}
                      aria-label={`${tool.enabled === false ? "启用" : "禁用"}工具 ${tool.name}`}
                      title={isViewer ? "只读成员模式无法启停工具" : tool.enabled === false ? "启用工具" : "禁用工具"}
                    >
                      <Power className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTest(tool)}
                      disabled={isViewer || testingName === tool.name || tool.enabled === false}
                      className="p-2 rounded-lg hover:bg-[#059669]/15 text-slate-400 hover:text-[#059669] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      aria-label={`试运行工具 ${tool.name}`}
                      title={
                        isViewer
                          ? "只读成员模式无法试运行工具"
                          : tool.enabled === false
                          ? "工具已禁用，启用后可试运行"
                          : testingName === tool.name
                          ? `正在测试端点，最多等待 ${Math.ceil((tool.timeoutMs ?? 10000) / 1000)} 秒...`
                          : `试运行 / 健康检查（端点超时 ${Math.ceil((tool.timeoutMs ?? 10000) / 1000)} 秒）`
                      }
                    >
                      <Activity
                        className={`w-4 h-4 ${testingName === tool.name ? "animate-pulse" : ""}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(tool)}
                      disabled={isViewer}
                      className="p-2 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      aria-label={`编辑工具 ${tool.name}`}
                      title={isViewer ? "只读成员模式无法编辑工具" : "编辑工具"}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(tool.name)}
                      disabled={isViewer}
                      className="p-2 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      aria-label={`注销工具 ${tool.name}`}
                      title={isViewer ? "只读成员模式无法注销工具" : "注销工具"}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </AsyncListState>
        </div>
      </div>

      {/* B-12：自定义确认框 */}
      <ConfirmDialog
        open={deleteTarget != null}
        title="注销 MCP 工具"
        description={`确定要注销工具「${deleteTarget ?? ""}」吗？Agent 将无法再调用该工具。`}
        confirmLabel="注销"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* M-11：试运行结果面板（中等 #11：状态/耗时/完整响应体可查看） */}
      {testResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]">
          <div className={`w-full max-w-lg rounded-2xl border shadow-2xl p-5 space-y-3 ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <h3 className="text-sm font-semibold">
                试运行结果：{testResult.name}
              </h3>
              <button
                type="button"
                onClick={() => setTestResult(null)}
                className="text-xs opacity-70 hover:opacity-100"
                aria-label="关闭试运行结果"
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
              <span className={`tabular-nums ${subtleText}`}>耗时 {testResult.elapsedMs} ms</span>
              <span className={`tabular-nums ${subtleText}`}>· {testResult.at}</span>
            </div>
            {/* 缺失功能 #2：试运行参数可编辑，不再固定发送空 {} */}
            <label className="text-xs space-y-1 block">
              <span className={subtleText}>试运行参数（JSON 对象，按参数 Schema 预生成示例值，可编辑后重跑）</span>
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
                disabled={testingName === testResult.name}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                {testingName === testResult.name ? "运行中..." : "以当前参数重跑"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(testResult.result);
                    setCopiedTest(true);
                    setTimeout(() => setCopiedTest(false), 1500);
                  } catch {
                    showToast("复制失败，请手动选择文本复制", "error");
                  }
                }}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10"
              >
                {copiedTest ? "已复制" : "复制完整响应"}
              </button>
              <button
                type="button"
                onClick={() => setTestResult(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
