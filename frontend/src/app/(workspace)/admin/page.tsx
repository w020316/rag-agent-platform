"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Globe,
  HeartPulse,
  History,
  KeyRound,
  Menu,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import { api, AdminHealth, AuditLogItem, TenantRow, TrendPoint } from "../../../lib/api";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

interface AdminUser {
  id: number;
  username: string;
  email: string;
  role: string;
  tenantRole?: string;
  disabled?: boolean;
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

const ACTION_LABELS: Record<string, string> = {
  USER_RESET_PASSWORD: "重置密码",
  USER_DISABLE: "禁用账号",
  USER_ENABLE: "启用账号",
  USER_DELETE: "删除账号",
  USER_ROLE_CHANGE: "角色变更",
  KB_DELETE: "删除知识库",
  DOC_BATCH_DELETE: "批量删除文档",
  TENANT_INVITE_CREATE: "生成邀请码",
  TENANT_INVITE_REVOKE: "撤销邀请码",
  TENANT_MEMBER_ROLE: "成员角色变更",
  TENANT_MEMBER_REMOVE: "移除成员",
  USER_BATCH: "批量用户治理",
  SYSTEM_CONFIG: "系统配置",
};

/** 后端时间戳为无时区的 UTC 字符串，展示时转为本地时间 */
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
  const { darkMode, role, username, language, setSidebarOpen, showToast } = useWorkspaceStore();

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

  const [trendDays, setTrendDays] = useState<7 | 30>(7);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [trendLoading, setTrendLoading] = useState(true);

  const [audits, setAudits] = useState<AuditLogItem[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditQuery, setAuditQuery] = useState("");
  const [appliedAuditQuery, setAppliedAuditQuery] = useState("");
  const [auditAction, setAuditAction] = useState("");

  // 租户视图 / 健康 / 配置 / 批量治理
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [tenantTotal, setTenantTotal] = useState(0);
  const [tenantPage, setTenantPage] = useState(1);
  const [tenantQuery, setTenantQuery] = useState("");
  const [appliedTenantQuery, setAppliedTenantQuery] = useState("");
  const [tenantsLoading, setTenantsLoading] = useState(true);
  const [tenantsError, setTenantsError] = useState<string | null>(null);
  const [tenantDeleteTarget, setTenantDeleteTarget] = useState<TenantRow | null>(null);
  const [tenantDeleteBusy, setTenantDeleteBusy] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [configErrors, setConfigErrors] = useState<{ minScore?: string; rateLimit?: string }>({});
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [config, setConfig] = useState<{
    minScore: number;
    rateLimitPerMinute: number;
    chatModel?: string;
    embeddingModel?: string;
  } | null>(null);
  const [configSaving, setConfigSaving] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [batchAction, setBatchAction] = useState<"disable" | "enable" | "delete" | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [disableTarget, setDisableTarget] = useState<AdminUser | null>(null);
  const [roleTarget, setRoleTarget] = useState<{ user: AdminUser; nextRole: string } | null>(null);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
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

  async function loadTrend() {
    setTrendLoading(true);
    try {
      const res = await api.adminTrend(trendDays);
      setTrend(Array.isArray(res) ? res : []);
    } catch {
      setTrend([]);
    } finally {
      setTrendLoading(false);
    }
  }

  async function loadAudits() {
    setAuditLoading(true);
    try {
      const res = await api.adminAuditLogs({
        page: auditPage,
        size: 20,
        q: appliedAuditQuery || undefined,
        action: auditAction || undefined,
      });
      setAudits(Array.isArray(res?.items) ? res.items : []);
      setAuditTotal(res?.total ?? 0);
    } catch {
      setAudits([]);
      setAuditTotal(0);
    } finally {
      setAuditLoading(false);
    }
  }

  async function loadTenants() {
    setTenantsLoading(true);
    setTenantsError(null);
    try {
      const res = await api.adminTenants({
        q: appliedTenantQuery || undefined,
        page: tenantPage,
        size: 20,
      });
      setTenants(Array.isArray(res?.items) ? res.items : []);
      setTenantTotal(res?.total ?? 0);
    } catch (err) {
      setTenants([]);
      setTenantTotal(0);
      setTenantsError(err instanceof Error ? err.message : "加载租户列表失败");
    } finally {
      setTenantsLoading(false);
    }
  }

  async function handleDeleteTenant() {
    if (!tenantDeleteTarget || tenantDeleteBusy) return;
    const tenantId = tenantDeleteTarget.tenantId;
    setTenantDeleteBusy(true);
    try {
      const res = await api.adminDeleteTenant(tenantId);
      setTenantDeleteTarget(null);
      showToast(`租户 #${tenantId} 已删除，清理 ${res?.deletedUsers ?? 0} 个账号`, "success");
      loadTenants();
      loadUsers();
      loadStats();
      loadTrend();
      loadAudits();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除租户失败");
    } finally {
      setTenantDeleteBusy(false);
    }
  }

  async function loadHealthAndConfig() {
    try {
      const [h, c] = await Promise.all([api.adminHealth(), api.adminConfig()]);
      setHealth(h);
      setConfig(c);
    } catch {
      // 忽略健康数据加载失败
    }
  }

  useEffect(() => {
    if (role !== "admin") return;
    loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, statsRange]);

  useEffect(() => {
    if (role !== "admin") return;
    loadTrend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, trendDays]);

  useEffect(() => {
    if (role !== "admin") return;
    loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, page, appliedQuery, roleFilter]);

  useEffect(() => {
    if (role !== "admin") return;
    loadAudits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, auditPage, appliedAuditQuery, auditAction]);

  useEffect(() => {
    if (role !== "admin") return;
    loadTenants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, tenantPage, appliedTenantQuery]);

  useEffect(() => {
    if (role !== "admin") return;
    loadHealthAndConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  useEffect(() => {
    setSelectedUserIds((prev) => prev.filter((id) => users.some((u) => u.id === id)));
  }, [users]);

  function handleSearch(e?: React.FormEvent) {
    e?.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }

  function handleRefresh() {
    loadStats();
    loadUsers();
    loadTrend();
    loadAudits();
    loadTenants();
    loadHealthAndConfig();
  }

  async function handleBatchUsers() {
    if (!batchAction || selectedUserIds.length === 0 || batchBusy) return;
    const action = batchAction;
    setBatchBusy(true);
    try {
      const res = await api.adminBatchUsers(action, selectedUserIds);
      showToast(`批量操作完成：成功 ${res.affected} 个`, res.skipped.length > 0 ? "info" : "success");
      if (res.skipped.length > 0) {
        showToast(`已跳过：${res.skipped.slice(0, 3).join("；")}${res.skipped.length > 3 ? " 等" : ""}`, "info");
      }
      setBatchAction(null);
      setSelectedUserIds([]);
      loadUsers();
      loadStats();
      loadTrend();
      loadAudits();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "批量操作失败");
    } finally {
      setBatchBusy(false);
    }
  }

  function validateConfig(next: { minScore: number; rateLimitPerMinute: number }) {
    const errors: { minScore?: string; rateLimit?: string } = {};
    if (!Number.isFinite(next.minScore) || next.minScore < 0 || next.minScore > 1) {
      errors.minScore = "相关性阈值需在 0 到 1 之间（例如 0.2）";
    }
    if (
      !Number.isFinite(next.rateLimitPerMinute) ||
      !Number.isInteger(next.rateLimitPerMinute) ||
      next.rateLimitPerMinute < 1 ||
      next.rateLimitPerMinute > 600
    ) {
      errors.rateLimit = "每分钟请求上限需为 1 到 600 之间的整数";
    }
    return errors;
  }

  async function handleSaveConfig() {
    if (!config) return;
    const errors = validateConfig(config);
    setConfigErrors(errors);
    if (Object.keys(errors).length > 0) {
      showToast(errors.minScore || errors.rateLimit || "配置参数超出允许范围，未保存", "error");
      return;
    }
    setConfigSaving(true);
    try {
      const updated = await api.adminUpdateConfig({
        minScore: config.minScore,
        rateLimitPerMinute: config.rateLimitPerMinute,
      });
      setConfig(updated);
      setConfigErrors({});
      showToast("运行时配置已保存并立即生效", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存配置失败");
    } finally {
      setConfigSaving(false);
    }
  }

  async function handleExportAudits() {
    try {
      const res = await api.adminAuditLogs({
        page: 1,
        size: 500,
        q: appliedAuditQuery || undefined,
        action: auditAction || undefined,
      });
      const list = res.items ?? [];
      if (list.length === 0) {
        showToast("暂无可导出的审计记录", "error");
        return;
      }
      const header = "time,actor,action,targetType,targetId,detail";
      const rows = list.map((a) =>
        [
          a.createdAt ?? "",
          `"${(a.actorName ?? "").replace(/"/g, '""')}"`,
          a.action,
          a.targetType ?? "",
          a.targetId ?? "",
          `"${(a.detail ?? "").replace(/"/g, '""')}"`,
        ].join(",")
      );
      const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const filename = `nexusrag-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      showToast(`已导出 ${list.length} 条审计记录：${filename}（浏览器默认下载目录）`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "导出失败");
    }
  }

  async function handleConfirmReset() {
    if (!resetTarget) return;
    const user = resetTarget;
    setResetTarget(null);
    setBusyUserId(user.id);
    try {
      const res = await api.adminResetPassword(user.id);
      setCopiedTemp(false);
      setResetResult(res);
      loadAudits();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重置密码失败");
    } finally {
      setBusyUserId(null);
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

  async function handleToggleStatus() {
    if (!disableTarget) return;
    const target = disableTarget;
    const nextDisabled = !target.disabled;
    setDisableTarget(null);
    setBusyUserId(target.id);
    try {
      await api.adminSetUserStatus(target.id, nextDisabled);
      showToast(`用户「${target.username}」已${nextDisabled ? "禁用" : "启用"}`, "success");
      loadUsers();
      loadAudits();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新账号状态失败");
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleDeleteUser() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setBusyUserId(target.id);
    try {
      await api.adminDeleteUser(target.id);
      showToast(`用户「${target.username}」已删除`, "success");
      loadUsers();
      // P3-14：删除后同步刷新统计卡片与趋势，避免仍显示删除前的数字
      loadStats();
      loadTrend();
      loadAudits();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除用户失败");
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleConfirmRoleChange() {
    if (!roleTarget) return;
    const { user, nextRole } = roleTarget;
    setRoleTarget(null);
    setBusyUserId(user.id);
    try {
      await api.adminSetUserRole(user.id, nextRole as "user" | "admin");
      showToast(`用户「${user.username}」角色已更新为 ${roleLabel(nextRole)}`, "success");
      loadUsers();
      loadAudits();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新角色失败");
    } finally {
      setBusyUserId(null);
    }
  }

  function handleExportTrend() {
    if (trend.length === 0) {
      showToast("暂无可导出的趋势数据", "error");
      return;
    }
    const header = "date,users,docs,conversations,messages,traces";
    const rows = trend.map((t) =>
      [t.date, t.users, t.docs, t.conversations, t.messages, t.traces].join(",")
    );
    const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const filename = `nexusrag-usage-trend-${trendDays}d.csv`;
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    showToast(`已导出近 ${trendDays} 天用量趋势（${filename}，浏览器默认下载目录）`, "success");
  }

  function roleLabel(value?: string | null): string {
    const en = language === "en";
    const map: Record<string, string> = en
      ? { user: "User", admin: "Admin" }
      : { user: "普通用户", admin: "管理员" };
    return (value && map[value]) || value || "-";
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
        { label: "回答点赞", value: stats.likeCount },
        { label: "回答点踩", value: stats.dislikeCount },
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
  const auditTotalPages = Math.max(1, Math.ceil(auditTotal / 20));
  const trendMax = Math.max(1, ...trend.map((t) => Math.max(t.messages, t.traces)));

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
            <p className={`text-[11px] ${subtleText}`}>全局用量、用户治理、审计日志与密码重置</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={usersLoading || statsLoading || trendLoading || auditLoading}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${usersLoading || statsLoading || trendLoading || auditLoading ? "animate-spin" : ""}`} />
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
                  disabled={statsLoading}
                  onClick={() => setStatsRange(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-60 ${
                    statsRange === opt.value ? "bg-[#2563EB] text-white" : subtleText
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          {statsLoading && (
            <p className={`text-[11px] flex items-center gap-1.5 ${subtleText}`} role="status">
              <RefreshCw className="w-3 h-3 animate-spin" />
              {`正在加载「${RANGE_OPTIONS.find((opt) => opt.value === statsRange)?.label}」用量统计，请稍候...`}
            </p>
          )}

          <div className={`grid grid-cols-2 sm:grid-cols-5 gap-3 transition-opacity ${statsLoading ? "opacity-50" : ""}`}>
            {statItems.map(({ label, value }) => (
              <div key={label} className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
                <div className={`text-[11px] ${subtleText}`}>{label}</div>
                <div className="text-lg font-semibold tabular-nums mt-0.5">
                  {statsLoading && !stats ? (
                    <span className="inline-block h-5 w-10 align-middle rounded bg-slate-500/20 animate-pulse" aria-label="加载中" />
                  ) : (
                    value ?? "-"
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/40 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium">
                {(stats?.rangeLabel ? String(stats.rangeLabel) : RANGE_OPTIONS.find((opt) => opt.value === statsRange)?.label) || "全部时间"}
                {statsRange === "all" ? "（累计）" : "范围内"}新增
              </span>
              <span className={`text-[10px] ${subtleText}`}>
                口径：上方为全库累计值；此处仅统计所选时间范围内的新增数据（「全部时间」即开站至今累计新增）
              </span>
            </div>
            <div className={`mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2 transition-opacity ${statsLoading ? "opacity-50" : ""}`}>
              {rangeItems.map(({ label, value }) => (
                <div key={label} className="px-2.5 py-2 rounded-lg border border-inherit">
                  <div className={`text-[10px] ${subtleText}`}>{label}</div>
                  <div className="text-sm font-semibold tabular-nums">
                    {statsLoading && !stats ? (
                      <span className="inline-block h-4 w-8 align-middle rounded bg-slate-500/20 animate-pulse" aria-label="加载中" />
                    ) : (
                      value ?? "-"
                    )}
                  </div>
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

        {/* 系统健康与运行时配置 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-[#2563EB]" />
            系统健康与运行时配置
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>数据库</div>
              <div className={`mt-0.5 font-semibold ${health?.dbUp ? "text-[#059669]" : "text-[#DC2626]"}`}>
                {health ? (health.dbUp ? "正常" : "异常") : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>进程运行</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {health ? `${Math.floor(health.uptimeSeconds / 60)} 分钟` : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>请求 / 失败</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {health ? `${health.totalRequests} / ${health.failedRequests}` : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>失败率</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {health ? `${(health.failureRate * 100).toFixed(2)}%` : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>24h 平均检索耗时</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {health ? `${health.avgLatencyMs24h} ms` : "-"}
              </div>
            </div>
          </div>
          {health && Object.keys(health.failedByPath ?? {}).length > 0 && (
            <div className={`text-[11px] ${subtleText}`}>
              失败路径 Top：{Object.entries(health.failedByPath).slice(0, 3).map(([p, c]) => `${p}×${c}`).join(" · ")}
            </div>
          )}
          {config && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <label className="text-[11px] space-y-1 block">
                <span className={subtleText}>相关性阈值（0-1）</span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={Number.isFinite(config.minScore) ? config.minScore : ""}
                  aria-invalid={configErrors.minScore ? true : undefined}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const next = { ...config, minScore: raw === "" ? NaN : Number(raw) };
                    setConfig(next);
                    setConfigErrors(validateConfig({ minScore: next.minScore, rateLimitPerMinute: config.rateLimitPerMinute }));
                  }}
                  className={`w-full px-2 py-1.5 text-xs rounded-lg bg-transparent border focus:outline-none focus:border-[#2563EB] tabular-nums ${
                    configErrors.minScore ? "border-[#DC2626]" : "border-slate-300 dark:border-slate-700"
                  }`}
                />
                {configErrors.minScore && (
                  <p role="alert" className="text-[11px] text-[#DC2626]">{configErrors.minScore}</p>
                )}
              </label>
              <label className="text-[11px] space-y-1 block">
                <span className={subtleText}>每分钟请求上限（1-600 整数）</span>
                <input
                  type="number"
                  min={1}
                  max={600}
                  step={1}
                  value={Number.isFinite(config.rateLimitPerMinute) ? config.rateLimitPerMinute : ""}
                  aria-invalid={configErrors.rateLimit ? true : undefined}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const next = { ...config, rateLimitPerMinute: raw === "" ? NaN : Number(raw) };
                    setConfig(next);
                    setConfigErrors(validateConfig({ minScore: config.minScore, rateLimitPerMinute: next.rateLimitPerMinute }));
                  }}
                  className={`w-full px-2 py-1.5 text-xs rounded-lg bg-transparent border focus:outline-none focus:border-[#2563EB] tabular-nums ${
                    configErrors.rateLimit ? "border-[#DC2626]" : "border-slate-300 dark:border-slate-700"
                  }`}
                />
                {configErrors.rateLimit && (
                  <p role="alert" className="text-[11px] text-[#DC2626]">{configErrors.rateLimit}</p>
                )}
              </label>
              <div className="text-[11px] space-y-1">
                <div className={subtleText}>模型（环境变量，只读）</div>
                <div className="truncate">{config.chatModel || "-"}</div>
                <div className={`truncate ${subtleText}`}>{config.embeddingModel || "-"}</div>
              </div>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={configSaving}
                className="px-3 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {configSaving ? "保存中..." : "保存配置"}
              </button>
            </div>
          )}
        </section>

        {/* 用量趋势 */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2563EB]" />
              用量趋势
            </h2>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl border border-inherit">
                {([7, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setTrendDays(d)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      trendDays === d ? "bg-[#2563EB] text-white" : subtleText
                    }`}
                  >
                    近 {d} 天
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleExportTrend}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-[11px] inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4 text-[10px]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" /> 消息
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#059669]" /> Traces
            </span>
            <span className={subtleText}>按天统计（UTC 日界）</span>
          </div>

          {trendLoading ? (
            <p className={`text-xs py-6 text-center ${subtleText}`}>加载趋势...</p>
          ) : trend.length === 0 ? (
            <p className={`text-xs py-6 text-center ${subtleText}`}>暂无趋势数据</p>
          ) : (
            <div className="flex gap-2">
              {/* P2-20：补 Y 轴刻度，柱高有可读参照 */}
              <div className={`h-28 flex flex-col justify-between text-[9px] tabular-nums text-right shrink-0 ${subtleText}`}>
                <span>{trendMax}</span>
                <span>{Math.round(trendMax / 2)}</span>
                <span>0</span>
              </div>
              <div className="overflow-x-auto flex-1">
                <div className="flex items-end gap-1.5 h-36 min-w-full">
                  {trend.map((t, idx) => (
                    <div
                      key={t.date}
                      className="flex flex-col items-center justify-end gap-0.5 min-w-[18px] flex-1"
                      title={`${t.date}：消息 ${t.messages} · Traces ${t.traces} · 文档 ${t.docs} · 新增用户 ${t.users}`}
                    >
                      <div className="flex items-end gap-0.5 h-28">
                        <div
                          className="w-2 rounded-t bg-[#2563EB]/80"
                          style={{ height: `${Math.max(2, (t.messages / trendMax) * 100)}%` }}
                        />
                        <div
                          className="w-2 rounded-t bg-[#059669]/80"
                          style={{ height: `${Math.max(2, (t.traces / trendMax) * 100)}%` }}
                        />
                      </div>
                      {(trendDays === 7 || idx % 5 === 0) && (
                        <span className={`text-[9px] tabular-nums ${subtleText}`}>
                          {t.date.slice(5)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 租户维度视图 */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#2563EB]" />
              {`租户视图（共 ${tenantTotal} 个）`}
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setTenantPage(1);
                setAppliedTenantQuery(tenantQuery.trim());
              }}
              className="flex items-center gap-1.5"
            >
              <input
                value={tenantQuery}
                onChange={(e) => setTenantQuery(e.target.value)}
                placeholder="租户 ID 或用户名"
                className="w-36 px-2.5 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB]"
              >
                搜索
              </button>
            </form>
          </div>
          <p className={`text-[11px] ${subtleText}`}>
            可删除测试/废弃租户：删除将清理该租户全部账号、知识库、文档、会话、工具、评估与审计数据；包含全局管理员的租户需先调整其角色，当前登录账号所属租户不可删除。
          </p>
          {tenantsError && (
            <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626] flex items-center justify-between gap-2">
              <span>{tenantsError}</span>
              <button
                type="button"
                onClick={loadTenants}
                className="px-2 py-1 rounded-lg border border-[#DC2626]/40 text-[11px] hover:bg-[#DC2626]/10"
              >
                重试
              </button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={`border-b border-inherit ${subtleText}`}>
                  <th className="py-2 pr-3 font-medium">租户 ID</th>
                  <th className="py-2 pr-3 font-medium">所有者</th>
                  <th className="py-2 pr-3 font-medium">成员</th>
                  <th className="py-2 pr-3 font-medium">知识库</th>
                  <th className="py-2 pr-3 font-medium">文档</th>
                  <th className="py-2 pr-3 font-medium">会话</th>
                  <th className="py-2 pr-3 font-medium">最近活跃</th>
                  <th className="py-2 font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-inherit">
                {tenantsLoading ? (
                  <tr>
                    <td colSpan={8} className={`py-6 text-center ${subtleText}`}>加载租户数据中...</td>
                  </tr>
                ) : (
                  tenants.map((t) => (
                    <tr key={t.tenantId} className="hover:bg-slate-500/5 transition-colors">
                      <td className="py-2 pr-3 tabular-nums">{t.tenantId}</td>
                      <td className="py-2 pr-3">{t.ownerName || "-"}</td>
                      <td className="py-2 pr-3 tabular-nums">{t.members}</td>
                      <td className="py-2 pr-3 tabular-nums">{t.kbCount}</td>
                      <td className="py-2 pr-3 tabular-nums">{t.docCount}</td>
                      <td className="py-2 pr-3 tabular-nums">{t.conversationCount}</td>
                      <td className={`py-2 pr-3 whitespace-nowrap tabular-nums ${subtleText}`}>
                        {formatTime(t.lastActiveAt)}
                      </td>
                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => setTenantDeleteTarget(t)}
                          className="px-2 py-1 rounded-lg border border-[#DC2626]/40 text-[#DC2626] text-[11px] hover:bg-[#DC2626]/10 transition-colors"
                          title={`删除租户 #${t.tenantId}`}
                        >
                          删除租户
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {!tenantsLoading && tenants.length === 0 && (
            <p className={`text-xs py-3 text-center ${subtleText}`}>暂无租户数据</p>
          )}
          <div className="flex items-center justify-end gap-1.5 text-[11px]">
            <span className={subtleText}>
              {`第 ${tenantPage} / ${Math.max(1, Math.ceil(tenantTotal / 20))} 页${tenantsLoading ? " · 加载中..." : ""}`}
            </span>
            <button
              type="button"
              onClick={() => {
                setTenantsLoading(true);
                setTenantPage((p) => Math.max(1, p - 1));
              }}
              disabled={tenantPage <= 1 || tenantsLoading}
              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              上一页
            </button>
            <button
              type="button"
              onClick={() => {
                setTenantsLoading(true);
                setTenantPage((p) => Math.min(Math.max(1, Math.ceil(tenantTotal / 20)), p + 1));
              }}
              disabled={tenantPage >= Math.ceil(tenantTotal / 20) || tenantsLoading}
              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </section>

        {/* 用户管理 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Users className="w-4 h-4 text-[#2563EB]" />
              {`用户管理（共 ${total} 人）`}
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

          {selectedUserIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 p-2 rounded-xl border border-[#2563EB]/40 bg-[#2563EB]/5 text-[11px]">
              <span className="text-[#2563EB] font-medium">已选 {selectedUserIds.length} 人</span>
              <button
                type="button"
                onClick={() => setBatchAction("disable")}
                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#D97706]"
              >
                批量禁用
              </button>
              <button
                type="button"
                onClick={() => setBatchAction("enable")}
                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#059669]"
              >
                批量启用
              </button>
              <button
                type="button"
                onClick={() => setBatchAction("delete")}
                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#DC2626] hover:text-[#DC2626]"
              >
                批量删除
              </button>
              <button
                type="button"
                onClick={() => setSelectedUserIds([])}
                className={`px-2 py-1 rounded-lg ${subtleText} hover:text-[#2563EB]`}
              >
                取消选择
              </button>
            </div>
          )}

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
                      <th className="py-2.5 pr-2 font-medium">
                        <input
                          type="checkbox"
                          className="w-3.5 h-3.5 accent-[#2563EB]"
                          checked={users.length > 0 && users.every((u) => selectedUserIds.includes(u.id))}
                          onChange={(e) =>
                            setSelectedUserIds(e.target.checked ? users.map((u) => u.id) : [])
                          }
                          aria-label="全选当前页用户"
                        />
                      </th>
                      <th className="py-2.5 pr-3 font-medium">ID</th>
                      <th className="py-2.5 pr-3 font-medium">用户名</th>
                      <th className="py-2.5 pr-3 font-medium">邮箱</th>
                      <th className="py-2.5 pr-3 font-medium">全局角色</th>
                      <th className="py-2.5 pr-3 font-medium">状态</th>
                      <th className="py-2.5 pr-3 font-medium">最后登录</th>
                      <th className="py-2.5 pr-3 font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-inherit">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-500/5 transition-colors">
                        <td className="py-2.5 pr-2">
                          <input
                            type="checkbox"
                            className="w-3.5 h-3.5 accent-[#2563EB]"
                            checked={selectedUserIds.includes(u.id)}
                            onChange={() =>
                              setSelectedUserIds((prev) =>
                                prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                              )
                            }
                            aria-label={`选择用户 ${u.username}`}
                          />
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{u.id}</td>
                        <td className="py-2.5 pr-3 font-medium">
                          {u.username}
                          {u.username === username && (
                            <span className={`ml-1 text-[10px] ${subtleText}`}>（当前）</span>
                          )}
                        </td>
                        <td className={`py-2.5 pr-3 ${subtleText}`}>{u.email || "-"}</td>
                        <td className="py-2.5 pr-3">
                          <select
                            value={u.role || "user"}
                            onChange={(e) => {
                              const nextRole = e.target.value;
                              if (nextRole === (u.role || "user")) return;
                              setRoleTarget({ user: u, nextRole });
                            }}
                            disabled={busyUserId === u.id || u.username === username}
                            aria-label={`调整 ${u.username} 的角色`}
                            title={
                              u.username === username
                                ? "当前登录账号不可自行降级，请由其他管理员操作"
                                : "调整全局角色"
                            }
                            className="px-1.5 py-1 rounded-md text-[10px] bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] disabled:opacity-50"
                          >
                            <option value="user" className="bg-slate-900 text-slate-100">{roleLabel("user")}</option>
                            <option value="admin" className="bg-slate-900 text-slate-100">{roleLabel("admin")}</option>
                          </select>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              u.disabled
                                ? "bg-[#DC2626]/15 text-[#DC2626]"
                                : "bg-[#059669]/15 text-[#059669]"
                            }`}
                          >
                            {u.disabled ? "已禁用" : "正常"}
                          </span>
                        </td>
                        <td className={`py-2.5 pr-3 whitespace-nowrap tabular-nums ${subtleText}`}>
                          {formatTime(u.lastLoginAt)}
                        </td>
                        <td className="py-2.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setResetTarget(u)}
                              disabled={busyUserId === u.id}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                              title={busyUserId === u.id ? "正在处理该账号操作，请稍候" : "重置密码"}
                            >
                              <KeyRound className="w-3 h-3" />
                              重置
                            </button>
                            <button
                              type="button"
                              onClick={() => setDisableTarget(u)}
                              disabled={busyUserId === u.id || u.username === username}
                              className={`px-2 py-1 rounded-lg border text-[11px] transition-colors disabled:opacity-40 ${
                                u.disabled
                                  ? "border-[#059669]/50 text-[#059669] hover:bg-[#059669]/10"
                                  : "border-slate-300 dark:border-slate-700 hover:border-[#D97706]"
                              }`}
                              title={u.disabled ? "启用账号" : u.username === username ? "不能禁用当前登录账号，请先使用其他管理员账号操作" : "禁用账号"}
                            >
                              {u.disabled ? "启用" : "禁用"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              disabled={busyUserId === u.id || u.role === "admin" || u.username === username}
                              className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors disabled:opacity-30"
                              title={
                                u.role === "admin"
                                  ? "管理员账号需先降级后才能删除"
                                  : u.username === username
                                  ? "不能删除当前登录账号"
                                  : "删除用户（需输入用户名确认）"
                              }
                              aria-label={`删除用户 ${u.username}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className={`text-[11px] ${subtleText}`}>
                规则说明：当前登录账号不可自行降级、禁用或删除（角色下拉与按钮置灰）；管理员账号需先降级后才能删除；
                删除或禁用时若涉及当前登录账号、租户所有者、唯一启用管理员，系统会自动跳过并给出原因。
              </p>

              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>
                  {`第 ${page} / ${totalPages} 页 · 共 ${total} 条${usersLoading ? " · 加载中..." : ""}`}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setUsersLoading(true);
                      setPage((p) => Math.max(1, p - 1));
                    }}
                    disabled={page <= 1 || usersLoading}
                    className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    上一页
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUsersLoading(true);
                      setPage((p) => Math.min(totalPages, p + 1));
                    }}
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

        {/* 审计日志 */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <History className="w-4 h-4 text-[#2563EB]" />
              {`操作审计日志（共 ${auditTotal} 条）`}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setAuditPage(1);
                  setAppliedAuditQuery(auditQuery.trim());
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder="搜索操作人 / 详情"
                  className="w-36 px-2.5 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB]"
                >
                  搜索
                </button>
              </form>
              <select
                value={auditAction}
                onChange={(e) => {
                  setAuditPage(1);
                  setAuditAction(e.target.value);
                }}
                className="px-2 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                aria-label="按动作筛选审计日志"
              >
                <option value="">全部动作</option>
                {Object.entries(ACTION_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleExportAudits}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-[11px] inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                导出
              </button>
              <button
                type="button"
                onClick={loadAudits}
                disabled={auditLoading}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-[11px] inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? "animate-spin" : ""}`} />
                刷新
              </button>
            </div>
          </div>
          <p className={`text-[10px] ${subtleText}`}>
            记录重置密码、启停账号、角色变更、删除知识库/文档、团队邀请等关键操作。
          </p>
          {auditLoading ? (
            <p className={`text-xs py-4 text-center ${subtleText}`}>加载中...</p>
          ) : audits.length === 0 ? (
            <p className={`text-xs py-4 text-center ${subtleText}`}>暂无审计记录</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={`border-b border-inherit ${subtleText}`}>
                      <th className="py-2 pr-3 font-medium">时间</th>
                      <th className="py-2 pr-3 font-medium">操作人</th>
                      <th className="py-2 pr-3 font-medium">动作</th>
                      <th className="py-2 pr-3 font-medium">对象</th>
                      <th className="py-2 font-medium">详情</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-inherit">
                    {audits.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-500/5 transition-colors">
                        <td className={`py-2 pr-3 whitespace-nowrap tabular-nums ${subtleText}`}>
                          {formatTime(a.createdAt)}
                        </td>
                        <td className="py-2 pr-3">{a.actorName || "-"}</td>
                        <td className="py-2 pr-3">
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#2563EB]/12 text-[#2563EB]">
                            {ACTION_LABELS[a.action] ?? a.action}
                          </span>
                        </td>
                        <td className={`py-2 pr-3 whitespace-nowrap ${subtleText}`}>
                          {a.targetType || "-"}
                          {a.targetId ? ` #${a.targetId}` : ""}
                        </td>
                        <td className={`py-2 max-w-xs truncate ${subtleText}`} title={a.detail ?? ""}>
                          {a.detail || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-end gap-1.5 text-[11px]">
                <span className={subtleText}>
                  {`第 ${auditPage} / ${auditTotalPages} 页${auditLoading ? " · 加载中..." : ""}`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAuditLoading(true);
                    setAuditPage((p) => Math.max(1, p - 1));
                  }}
                  disabled={auditPage <= 1 || auditLoading}
                  className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-40"
                >
                  上一页
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuditLoading(true);
                    setAuditPage((p) => Math.min(auditTotalPages, p + 1));
                  }}
                  disabled={auditPage >= auditTotalPages || auditLoading}
                  className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-40"
                >
                  下一页
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {/* 二次确认：批量用户治理 */}
      <ConfirmDialog
        open={batchAction != null}
        title={
          batchAction === "delete"
            ? "批量删除用户"
            : batchAction === "disable"
            ? "批量禁用用户"
            : "批量启用用户"
        }
        description={`将对选中的 ${selectedUserIds.length} 个用户执行「${
          batchAction === "delete" ? "删除" : batchAction === "disable" ? "禁用" : "启用"
        }」操作。${
          batchAction === "delete"
            ? "删除后个人数据不可恢复；管理员、租户所有者与当前账号会被自动跳过。"
            : "操作立即生效并写入审计日志。"
        }`}
        confirmLabel={batchAction === "delete" ? "确认删除" : "确认执行"}
        danger={batchAction !== "enable"}
        busy={batchBusy}
        onConfirm={handleBatchUsers}
        onCancel={() => !batchBusy && setBatchAction(null)}
      />

      {/* 二次确认：删除租户 */}
      <ConfirmDialog
        open={tenantDeleteTarget != null}
        title={`删除租户 #${tenantDeleteTarget?.tenantId ?? ""}`}
        description={`将永久删除租户 #${tenantDeleteTarget?.tenantId ?? ""}（所有者：${tenantDeleteTarget?.ownerName || "-"}，成员 ${tenantDeleteTarget?.members ?? 0} 人，知识库 ${tenantDeleteTarget?.kbCount ?? 0} 个）的全部账号与租户数据，包括知识库、文档、会话、工具、评估与审计记录，不可恢复。请输入租户 ID 确认。`}
        confirmLabel="永久删除租户"
        danger
        requireText={tenantDeleteTarget ? String(tenantDeleteTarget.tenantId) : ""}
        busy={tenantDeleteBusy}
        onConfirm={handleDeleteTenant}
        onCancel={() => !tenantDeleteBusy && setTenantDeleteTarget(null)}
      />

      {/* 二次确认：重置密码 */}
      <ConfirmDialog
        open={resetTarget != null}
        title="重置用户密码"
        description={`将把用户「${resetTarget?.username ?? ""}」的密码重置为一次性临时密码，该用户当前登录会话可能需要重新登录。此操作会立即生效并写入审计日志。`}
        confirmLabel="确认重置"
        danger
        onConfirm={handleConfirmReset}
        onCancel={() => setResetTarget(null)}
      />

      {/* 二次确认：启停账号 */}
      <ConfirmDialog
        open={disableTarget != null}
        title={disableTarget?.disabled ? "启用账号" : "禁用账号"}
        description={
          disableTarget?.disabled
            ? `启用后用户「${disableTarget?.username ?? ""}」可正常登录并访问其租户数据。`
            : `禁用后用户「${disableTarget?.username ?? ""}」将立即无法登录，现有登录状态也会失效。`
        }
        confirmLabel={disableTarget?.disabled ? "确认启用" : "确认禁用"}
        danger={!disableTarget?.disabled}
        onConfirm={handleToggleStatus}
        onCancel={() => setDisableTarget(null)}
      />

      {/* 二次确认：全局角色调整 */}
      <ConfirmDialog
        open={roleTarget != null}
        title="调整全局角色"
        description={`确定将用户「${roleTarget?.user.username ?? ""}」的全局角色从「${roleLabel(
          roleTarget?.user.role ?? "user"
        )}」调整为「${roleLabel(roleTarget?.nextRole ?? "")}」吗？${
          roleTarget?.nextRole === "admin"
            ? "管理员可访问管理控制台并管理全部用户。"
            : "降级后该用户将无法访问管理控制台。"
        }`}
        confirmLabel="确认调整"
        danger={roleTarget?.nextRole !== "admin"}
        onConfirm={handleConfirmRoleChange}
        onCancel={() => setRoleTarget(null)}
      />

      {/* 二次确认：删除用户（输入用户名） */}
      <ConfirmDialog
        open={deleteTarget != null}
        title="删除用户"
        description={`将删除用户「${deleteTarget?.username ?? ""}」及其个人会话、API Key、评估与 Traces。若其为租户最后一名成员，将同时清理该租户知识库与工具。此操作不可恢复。`}
        confirmLabel="永久删除"
        danger
        requireText={deleteTarget?.username ?? ""}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* 重置密码结果 */}
      {resetResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}>
            <h3 className="text-sm font-semibold">密码已重置</h3>
            <p className={`text-xs ${subtleText}`}>
              {`用户「${resetResult.username}」的临时密码如下，建议要求该用户登录后立即修改密码：`}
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
