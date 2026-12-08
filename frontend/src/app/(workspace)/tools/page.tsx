"use client";

import React, { useEffect, useState } from "react";
import { Menu, Plus, Trash2, Wrench } from "lucide-react";
import { api, McpTool } from "../../../lib/api";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

export default function McpToolsPage() {
  const { darkMode, setSidebarOpen } = useWorkspaceStore();

  const [tools, setTools] = useState<McpTool[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [method, setMethod] = useState("POST");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function loadTools() {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listMcpTools();
      setTools(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载 MCP 工具列表失败");
      setTools([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTools();
  }, []);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    // 显式校验并给出表单内错误提示（M-3：原生 required/type=url 校验失败时可能静默拦截，无任何可见反馈）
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
    setFormError(null);
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.registerMcpTool({
        name: trimmedName,
        description: description.trim(),
        endpointUrl: trimmedUrl,
        method,
      });
      setTools((prev) => [created, ...prev.filter((t) => t.name !== created.name)]);
      setName("");
      setDescription("");
      setEndpointUrl("");
      setMethod("POST");
      setShowForm(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "注册 MCP 工具失败";
      setError(message);
      setFormError(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(toolName: string) {
    if (!window.confirm(`确定要注销 MCP 工具「${toolName}」吗？`)) return;
    setError(null);
    try {
      await api.deleteMcpTool(toolName);
      setTools((prev) => prev.filter((t) => t.name !== toolName));
    } catch (err) {
      setError(err instanceof Error ? err.message : "注销 MCP 工具失败");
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
              管理 Agent 可调用的外部 MCP 工具与 HTTP 端点
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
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
            <div className="text-xs font-semibold">注册新 MCP 工具</div>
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
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (formError) setFormError(null);
                }}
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
            <input
              value={endpointUrl}
              onChange={(e) => {
                setEndpointUrl(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="端点 URL（如 https://example.com/mcp/weather）"
              className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="工具描述（帮助 Agent 理解何时调用）"
              className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {submitting ? "注册中..." : "确认注册"}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          <h2 className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            已注册工具 ({tools.length})
          </h2>
          {loading ? (
            <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
              加载中...
            </div>
          ) : tools.length === 0 ? (
            <div className={`p-6 rounded-2xl border text-xs text-center ${cardBg} ${subtleText}`}>
              暂无已注册的 MCP 工具，点击右上角「注册工具」添加。
            </div>
          ) : (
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
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold truncate">{tool.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#2563EB]/12 text-[#2563EB]">
                          {tool.method || "POST"}
                        </span>
                      </div>
                      {tool.description && (
                        <p className={`text-xs ${subtleText}`}>{tool.description}</p>
                      )}
                      <p className={`text-[11px] font-mono truncate ${subtleText}`}>
                        {tool.endpointUrl}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(tool.name)}
                    className="p-2 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors shrink-0"
                    aria-label={`注销工具 ${tool.name}`}
                    title="注销工具"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
