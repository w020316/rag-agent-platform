"use client";

import React, { useEffect, useState } from "react";
import {
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  KeyRound,
  Menu,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { api } from "../../../lib/api";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

interface AdminUser {
  id: number;
  username: string;
  email: string;
  role: string;
  tenantId: number;
  lastLoginAt?: string | null;
  createdAt: string;
}

type StatsRange = "all" | "7d" | "30d";

const RANGE_OPTIONS: { value: StatsRange; label: string }[] = [
  { value: "all", label: "全部时间" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
];

/** 后端时间戳为无时区的 UTC 字符串，展示时转为本地时间，避免与北京时间相差 8 小时 */
function formatTime(value?: string | null): string {
  if (!value) return "-";
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(value);
  const d = new Date(hasZone ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return value.replace("T", " ").slice(0, 19);
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export default function AdminPage() {
  const { darkMode, role, setSidebarOpen, showToast } = useWorkspaceStore();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [usersLoading, setUsersLoading] = useState(true);

  const [stats, setStats] = useState<Record<string, string | number> | null>(null);
  const [statsRange, setStatsRange] = useState<StatsRange>("all");
  const [statsLoading, setStatsLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [resettingId, setResettingId] = useState<number | null>(null);
  const [resetResult, setResetResult] = useState<{ username: string; tempPassword: string } | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);

  async function loadUsers() {
    setUsersLoading(true);
    setError(null);
    try {
      const res = await api.adminListUsers({
        q: appliedQuery || undefined,
        role: roleFilter || undefined,
        page,
        size: pageSize,
      });
      setUsers(Array.isArray(res?.items) ? res.items : []);
      setTotal(res?.total ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载用户列表失败");
      setUsers([]);
      setTotal(0);
    } finally {
      setUsersLoading(false);
    }
  }

  async function loadStats() {
    setStatsLoading(true);
    try {
      const res = await api.adminStats(statsRange);
      setStats(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载用量统计失败");
    } finally {
      setStatsLoading(false);
    }
  }

  useEffect(() => {
    if (role === "admin") {
      loadStats();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, statsRange]);

  useEffect(() => {
    if (role === "admin") {
      loadUsers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, page, appliedQuery, roleFilter]);

  function handleSearch(e?: React.FormEvent) {
    e?.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }

  function handleRefresh() {
    loadStats();
    loadUsers();
  }

  /** 重置密码需二次确认（P1-N1）：与删除知识库/会话的危险操作保持同一安全等级 */
  async function handleConfirmReset() {
    if (!resetTarget) return;
    const user = resetTarget;
    setResetTarget(null);
    setResettingId(user.id);
    try {
      const res = await api.adminResetPassword(user.id);
      setCopiedTemp(false);
      setResetResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重置密码失败");
    } finally {
      setResettingId(null);
    }
  }

  async function handleCopyTempPassword() {
    if (!resetResult) return;
    try {
      await navigator.clipboard.writeText(resetResult.tempPassword);
      setCopiedTemp(true);
      setTimeout(() => setCopiedTemp(false), 1800);
      showToast("临时密码已复制", "success");
    } catch {
      showToast("复制失败，请手动选中临时密码复制");
    }
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";

  if (role != null && role !== "admin") {
    return (
      <div className={`flex-1 flex items-center justify-center ${darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900"}`}>
        <div className="text-center space-y-3">
          <ShieldCheck className="w-10 h-10 mx-auto text-slate-500" />
          <h1 className="text-sm font-semibold">需要管理员权限</h1>
          <p className={`text-xs ${subtleText}`}>
            当前账号无权访问管理控制台，请联系管理员申请管理员角色。
          </p>
        </div>
      </div>
    );
  }

  const statItems = stats
    ? [
        { label: "用户数", value: stats.userCount },
        { label: "租户数", value: stats.tenantCount },
        { label: "知识库", value: stats.kbCount },
        { label: "文档总数", value: stats.docCount },
        { label: "已就绪文档", value: stats.readyDocCount },
        { label: "分块总数", value: stats.chunkCount },
        { label: "对话数", value: stats.conversationCount },
        { label: "消息数", value: stats.messageCount },
        { label: "RAG Traces", value: stats.traceCount },
        { label: "MCP 工具", value: stats.mcpToolCount },
      ]
    : [];

  const rangeItems = stats
    ? [
        { label: "新增用户", value: stats.rangeNewUserCount },
        { label: "新增文档", value: stats.rangeDocCount },
        { label: "新增对话", value: stats.rangeConversationCount },
        { label: "新增消息", value: stats.rangeMessageCount },
        { label: "新增 Traces", value: stats.rangeTraceCount },
      ]
    : [];

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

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
            <h1 className="text-sm font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
              管理控制台
            </h1>
            <p className={`text-[11px] ${subtleText}`}>全局用量统计、用户管理与密码重置</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={usersLoading || statsLoading}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${usersLoading || statsLoading ? "animate-spin" : ""}`} />
          <span>刷新</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl w-full mx-auto space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
            {error}
          </div>
        )}

        {/* 全局统计 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#2563EB]" />
              全局用量统计
            </h2>
            <div className="flex items-center gap-1 p-1 rounded-xl border border-inherit">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatsRange(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    statsRange === opt.value ? "bg-[#2563EB] text-white" : subtleText
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {statItems.map(({ label, value }) => (
              <div key={label} className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
                <div className={`text-[11px] ${subtleText}`}>{label}</div>
                <div className="text-lg font-semibold tabular-nums mt-0.5">{value ?? "-"}</div>
              </div>
            ))}
          </div>

          <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/40 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium">
                {String(stats?.rangeLabel ?? "全部时间")}新增
              </span>
              <span className={`text-[10px] ${subtleText}`}>
                口径：上方为全库累计值，此处仅统计所选时间范围内的新增数据
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2">
              {rangeItems.map(({ label, value }) => (
                <div key={label} className="px-2.5 py-2 rounded-lg border border-inherit">
                  <div className={`text-[10px] ${subtleText}`}>{label}</div>
                  <div className="text-sm font-semibold tabular-nums">{value ?? "-"}</div>
                </div>
              ))}
            </div>
            {stats?.generatedAt && (
              <div className={`mt-2 text-[10px] ${subtleText}`}>
                统计时间：{formatTime(String(stats.generatedAt))}
              </div>
            )}
          </div>
        </section>

        {/* 用户管理 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Users className="w-4 h-4 text-[#2563EB]" />
              用户管理（共 {total} 人）
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <form onSubmit={handleSearch} className="flex items-center gap-1.5">
                <div className="relative">
                  <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${subtleText}`} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索用户名或邮箱"
                    className="w-44 pl-8 pr-2 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] transition-colors"
                >
                  搜索
                </button>
              </form>
              <select
                value={roleFilter}
                onChange={(e) => {
                  setPage(1);
                  setRoleFilter(e.target.value);
                }}
                aria-label="按角色筛选"
                className="px-2 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              >
                <option value="" className="bg-slate-900 text-slate-100">全部角色</option>
                <option value="user" className="bg-slate-900 text-slate-100">普通用户</option>
                <option value="admin" className="bg-slate-900 text-slate-100">管理员</option>
              </select>
            </div>
          </div>

          {usersLoading ? (
            <p className={`text-xs py-4 text-center ${subtleText}`}>加载中...</p>
          ) : users.length === 0 ? (
            <p className={`text-xs py-4 text-center ${subtleText}`}>
              {appliedQuery || roleFilter ? "没有匹配的用户" : "暂无用户数据"}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={`border-b border-inherit ${subtleText}`}>
                      <th className="py-2.5 pr-4 font-medium">ID</th>
                      <th className="py-2.5 pr-4 font-medium">用户名</th>
                      <th className="py-2.5 pr-4 font-medium">邮箱</th>
                      <th className="py-2.5 pr-4 font-medium">角色</th>
                      <th className="py-2.5 pr-4 font-medium">租户</th>
                      <th className="py-2.5 pr-4 font-medium">最后登录</th>
                      <th className="py-2.5 pr-4 font-medium">创建时间</th>
                      <th className="py-2.5 font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-inherit">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-500/5 transition-colors">
                        <td className="py-2.5 pr-4 tabular-nums">{u.id}</td>
                        <td className="py-2.5 pr-4 font-medium">{u.username}</td>
                        <td className={`py-2.5 pr-4 ${subtleText}`}>{u.email || "-"}</td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              u.role === "admin"
                                ? "bg-[#2563EB]/15 text-[#2563EB]"
                                : "bg-slate-500/15 text-slate-400"
                            }`}
                          >
                            {u.role || "user"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums">{u.tenantId}</td>
                        <td className={`py-2.5 pr-4 whitespace-nowrap tabular-nums ${subtleText}`}>
                          {formatTime(u.lastLoginAt)}
                        </td>
                        <td className={`py-2.5 pr-4 whitespace-nowrap tabular-nums ${subtleText}`}>
                          {formatTime(u.createdAt)}
                        </td>
                        <td className="py-2.5">
                          <button
                            type="button"
                            onClick={() => setResetTarget(u)}
                            disabled={resettingId === u.id}
                            className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                          >
                            <KeyRound className="w-3 h-3" />
                            {resettingId === u.id ? "重置中..." : "重置密码"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>
                  第 {page} / {totalPages} 页 · 共 {total} 条
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1 || usersLoading}
                    className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    上一页
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages || usersLoading}
                    className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    下一页
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* 重置密码二次确认（P1-N1） */}
      <ConfirmDialog
        open={resetTarget != null}
        title="重置用户密码"
        description={`将把用户「${resetTarget?.username ?? ""}」的密码重置为一次性临时密码，该用户当前登录会话可能需要重新登录。此操作会立即生效。`}
        confirmLabel="确认重置"
        danger
        onConfirm={handleConfirmReset}
        onCancel={() => setResetTarget(null)}
      />

      {/* 重置密码结果 */}
      {resetResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}>
            <h3 className="text-sm font-semibold">密码已重置</h3>
            <p className={`text-xs ${subtleText}`}>
              用户「{resetResult.username}」的临时密码如下，建议要求该用户登录后立即修改密码：
            </p>
            <code className="block p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 font-mono text-sm break-all select-all">
              {resetResult.tempPassword}
            </code>
            <p className={`text-[11px] ${subtleText}`}>
              有效期建议 24 小时内完成登录并修改；关闭本窗口后不再显示明文。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleCopyTempPassword}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 inline-flex items-center gap-1.5"
              >
                {copiedTemp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedTemp ? "已复制" : "复制密码"}
              </button>
              <button
                type="button"
                onClick={() => setResetResult(null)}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white"
              >
                我已保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
