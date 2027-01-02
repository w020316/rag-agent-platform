"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Check,
  Database,
  Mail,
  Server,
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
  UserPlus,
  Upload,
  Eye,
  X,
} from "lucide-react";
import { api, AdminHealth, AdminOpsStatus, AuditLogItem, GovernanceConversation, TenantRow, TrendPoint } from "../../../lib/api";
import { AsyncListState } from "../../../components/AsyncListState";
import { passwordStrengthError, PASSWORD_RULE_MESSAGE, usernameError } from "../../../lib/validation";
import { translateAuditDetail } from "../../../lib/auditI18n";
import { getAuditActionLabel } from "../../../lib/auditLabels";
import { formatExportTime, localDateStamp, localTimezoneLabel } from "../../../lib/time";
import { csvLine } from "../../../lib/csv";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";
import {
  batchImportAdminUsers,
  createAdminUser,
  getAdminUserDetail,
  type AdminUserDetail,
  type BatchImportFailure,
  type BatchImportUserItem,
} from "../../../lib/adminKeysApi";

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

const AUDIT_FILTER_ACTIONS = [
  "USER_RESET_PASSWORD", "USER_DISABLE", "USER_ENABLE", "USER_DELETE", "USER_ROLE_CHANGE", "USER_BATCH",
  "TENANT_DELETE", "TENANT_INVITE_CREATE", "TENANT_INVITE_REVOKE", "TENANT_MEMBER_ROLE", "TENANT_MEMBER_REMOVE",
  "TENANT_MEMBER_RESET_PASSWORD", "TENANT_OWNERSHIP_TRANSFER", "TENANT_LEAVE",
  "KB_DELETE", "DOC_BATCH_DELETE", "SYSTEM_CONFIG",
  "LOGIN_SUCCESS", "LOGIN_FAILED", "LOGOUT", "ACCOUNT_REGISTER", "PASSWORD_CHANGE", "PASSWORD_RESET",
  // P1-03：下拉按标签去重——历史别名 APIKEY_* 与 API_KEY_* 标签相同，只保留正式键，避免「创建/吊销/删除 API Key」重复 3 项
  "API_KEY_CREATE", "API_KEY_REVOKE", "API_KEY_DELETE",
  "MCP_CREATE", "MCP_UPDATE", "MCP_DELETE", "MCP_TOOL_TEST", "KB_CREATE", "KB_UPDATE", "DOC_UPLOAD", "DOC_DELETE",
  "EVAL_CREATE", "EVAL_UPDATE", "EVAL_DELETE",
];

const TARGET_TYPE_LABELS: Record<string, string> = {
  USER: "用户",
  TENANT: "租户",
  TENANT_INVITE: "邀请码",
  KNOWLEDGE_BASE: "知识库",
  KB_DOCUMENT: "文档",
  CONFIG: "配置",
};

const TARGET_TYPE_LABELS_EN: Record<string, string> = {
  USER: "User",
  TENANT: "Tenant",
  TENANT_INVITE: "Invite",
  KNOWLEDGE_BASE: "Knowledge Base",
  KB_DOCUMENT: "Document",
  CONFIG: "Config",
};

const ORPHAN_SCAN_LABELS: Record<string, string> = {
  kbOrphan_conversationCount: "悬空知识库会话绑定",
  kbOrphan_chat_sessionCount: "悬空知识库聊天会话绑定",
  kbOrphan_rag_evalCount: "孤儿评估（父知识库已删除）",
  kbOrphan_rag_eval_batchCount: "孤儿评估批次（父知识库已删除）",
  kbOrphan_rag_traceCount: "悬空 Trace 知识库绑定",
  kbOrphan_kb_upload_sessionCount: "残留上传会话记录",
  convOrphan_rag_traceCount: "悬空 Trace 会话绑定",
  orphanBatchItemCount: "孤儿批次子项",
};

const ORPHAN_CLEAN_LABELS: Record<string, string> = {
  conversationUnbound: "解绑会话失效知识库",
  chatSessionUnbound: "解绑聊天会话失效知识库",
  traceKbUnbound: "解绑 Trace 失效知识库",
  evalBatchItemsDeleted: "清理孤儿批次子项",
  evalBatchesDeleted: "清理孤儿评估批次",
  evalsDeleted: "清理孤儿评估记录",
  orphanBatchItemsWithoutBatchDeleted: "清理无批次归属子项",
  traceConversationUnbound: "解绑 Trace 失效会话引用",
  uploadSessionsDeleted: "清理残留上传会话",
};

const OWNER_DISABLE_TIP = "该用户是租户所有者，为保护团队管理连续性不可直接禁用";

/** 历史审计详情可能混入英文动作词（如「批量 delete」），展示与导出时统一为中文 */
function normalizeAuditDetail(action: string, detail?: string | null): string {
  if (!detail) return "";
  let text = detail;
  if (action === "USER_BATCH" || action.startsWith("USER_BATCH")) {
    text = text
      .replace(/批量\s*delete/gi, "批量删除")
      .replace(/批量\s*disable/gi, "批量禁用")
      .replace(/批量\s*enable/gi, "批量启用");
  }
  return text;
}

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

/** 统一运行时长格式：英文 <60min 用 Xm、>=60min 用 Xh Ym；中文对应 X 分钟 / X 小时 Y 分 */
function formatUptime(seconds?: number | null, lang: "zh" | "en" = "zh"): string {
  const totalMin = Math.max(0, Math.floor(Number(seconds ?? 0) / 60));
  if (totalMin < 60) return lang === "en" ? `${totalMin}m` : `${totalMin} 分钟`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return lang === "en" ? `${h}h ${m}m` : `${h} 小时 ${m} 分`;
}

/** P1-05：后端响应字段缺失/非数值时兜底为 null，避免 undefined 参与运算显示 NaN 或抛 TypeError */
function safeNum(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeImportRole(role?: string): string {
  const r = (role || "").trim();
  if (!r) return "user";
  const lower = r.toLowerCase();
  if (lower === "admin" || r === "管理员") return "admin";
  if (lower === "user" || r === "普通用户") return "user";
  return r;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** 支持粘贴 JSON 数组 / {users:[...]} 或 CSV（username,password,email,role） */
function parseBatchImportText(text: string): { users: BatchImportUserItem[]; errors: string[] } {
  const trimmed = text.trim();
  if (!trimmed) return { users: [], errors: [] };
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.users) ? parsed.users : null;
      if (!list) return { users: [], errors: ["JSON 需为用户数组或包含 users 数组的对象"] };
      const users: BatchImportUserItem[] = [];
      const errors: string[] = [];
      list.forEach((row: Record<string, unknown>, idx: number) => {
        const u = String(row?.username ?? "").trim();
        const p = String(row?.password ?? "");
        const email = row?.email != null && String(row.email).trim() !== "" ? String(row.email).trim() : undefined;
        const role = normalizeImportRole(row?.role != null ? String(row.role) : undefined);
        if (!u || !p) { errors.push(`第 ${idx + 1} 条缺少 username 或 password`); return; }
        users.push({ username: u, password: p, ...(email ? { email } : {}), role });
      });
      return { users, errors };
    } catch (e) {
      return { users: [], errors: [`JSON 解析失败：${e instanceof Error ? e.message : "格式错误"}`] };
    }
  }
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const users: BatchImportUserItem[] = [];
  const errors: string[] = [];
  lines.forEach((line, idx) => {
    const cells = parseCsvLine(line);
    if (idx === 0 && (cells[0] || "").toLowerCase() === "username") return;
    const [u = "", p = "", email = "", role = ""] = cells;
    if (!u || !p) { errors.push(`第 ${idx + 1} 行缺少 username 或 password`); return; }
    users.push({ username: u, password: p, ...(email ? { email } : {}), role: normalizeImportRole(role) });
  });
  return { users, errors };
}

/** 初始密码强度提示（规则底线为 passwordStrengthError） */
function passwordStrengthMeta(pwd: string, en: boolean): { score: number; label: string; barClass: string } {
  if (!pwd) return { score: 0, label: en ? "Enter a password" : "请输入初始密码", barClass: "bg-slate-300" };
  let score = 0;
  if (pwd.length >= 6) score++;
  if (pwd.length >= 10) score++;
  if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  const level = score <= 1 ? 1 : score === 2 ? 2 : score === 3 ? 3 : 4;
  const labels = en ? ["", "Weak", "Fair", "Good", "Strong"] : ["", "弱", "中等", "较强", "强"];
  const bars = ["", "bg-[#DC2626]", "bg-[#D97706]", "bg-[#2563EB]", "bg-[#059669]"];
  return { score: level * 25, label: labels[level], barClass: bars[level] };
}

export default function AdminPage() {
  const { darkMode, role, username, language, tenantRole, setSidebarOpen, showToast } = useWorkspaceStore();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);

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
  const [auditFrom, setAuditFrom] = useState("");
  const [auditTo, setAuditTo] = useState("");
  const [auditError, setAuditError] = useState<string | null>(null);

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
  const [configErrors, setConfigErrors] = useState<{ minScore?: string; rateLimit?: string; traceRetention?: string }>({});
  const [opsStatus, setOpsStatus] = useState<AdminOpsStatus | null>(null);
  const [opsLoading, setOpsLoading] = useState(false);
  const [opsError, setOpsError] = useState<string | null>(null);
  const [testMailBusy, setTestMailBusy] = useState(false);
  const [testMailResult, setTestMailResult] = useState<{ sent: boolean; message: string } | null>(null);
  const [resetMailBusy, setResetMailBusy] = useState(false);
  const [orphans, setOrphans] = useState<Record<string, unknown> | null>(null);
  const [orphansLoading, setOrphansLoading] = useState(false);
  const [orphansError, setOrphansError] = useState<string | null>(null);
  const [cleanupOrphansOpen, setCleanupOrphansOpen] = useState(false);
  const [cleanupOrphansBusy, setCleanupOrphansBusy] = useState(false);
  const [cleanupResult, setCleanupResult] = useState<Record<string, unknown> | null>(null);
  const [batchResult, setBatchResult] = useState<{ actionText: string; affected: number; skipped: string[] } | null>(null);
  const [myTenantId, setMyTenantId] = useState<number | null>(null);
  const [govTarget, setGovTarget] = useState<AdminUser | null>(null);
  const [govList, setGovList] = useState<GovernanceConversation[]>([]);
  const [govLoading, setGovLoading] = useState(false);
  const [govError, setGovError] = useState<string | null>(null);
  const [govDeleteTarget, setGovDeleteTarget] = useState<GovernanceConversation | null>(null);
  const [govDeleteBusy, setGovDeleteBusy] = useState(false);
  const [govDeleteTraces, setGovDeleteTraces] = useState(false);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [config, setConfig] = useState<{
    minScore: number;
    rateLimitPerMinute: number;
    traceRetentionDays?: number;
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
  const [resetResult, setResetResult] = useState<{ username: string; tempPassword: string | null; custom?: boolean } | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);
  const [resetPasswordInput, setResetPasswordInput] = useState("");
  const [resetError, setResetError] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [healthInterval, setHealthInterval] = useState<0 | 30 | 60>(30);
  const [healthUpdatedAt, setHealthUpdatedAt] = useState<string | null>(null);
  const [healthRefreshing, setHealthRefreshing] = useState(false);
  const [exportingUsers, setExportingUsers] = useState(false);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [cuUsername, setCuUsername] = useState("");
  const [cuPassword, setCuPassword] = useState("");
  const [cuEmail, setCuEmail] = useState("");
  const [cuRole, setCuRole] = useState<"user" | "admin">("user");
  const [cuTenantId, setCuTenantId] = useState("");
  const [cuError, setCuError] = useState("");
  const [cuBusy, setCuBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<{ created: number; failed: BatchImportFailure[] } | null>(null);
  const [detailTarget, setDetailTarget] = useState<AdminUser | null>(null);
  const [detailData, setDetailData] = useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const usersSeqRef = useRef(0);
  const tenantsSeqRef = useRef(0);
  const auditsSeqRef = useRef(0);
  const trendSeqRef = useRef(0);

  async function loadUsers() {
    const seq = ++usersSeqRef.current;
    setUsersLoading(true);
    setUsersError(null);
    try {
      const res = await api.adminListUsers({
        q: appliedQuery || undefined,
        role: roleFilter || undefined,
        page,
        size: pageSize,
      });
      if (seq !== usersSeqRef.current) return;
      setUsers(Array.isArray(res?.items) ? res.items : []);
      setTotal(res?.total ?? 0);
    } catch (err) {
      if (seq !== usersSeqRef.current) return;
      setUsersError(err instanceof Error ? err.message : "加载用户列表失败");
    } finally {
      if (seq === usersSeqRef.current) setUsersLoading(false);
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
    const seq = ++trendSeqRef.current;
    setTrendLoading(true);
    try {
      const res = await api.adminTrend(trendDays);
      if (seq !== trendSeqRef.current) return;
      setTrend(Array.isArray(res) ? res : []);
    } catch {
      if (seq !== trendSeqRef.current) return;
      setTrend([]);
    } finally {
      if (seq === trendSeqRef.current) setTrendLoading(false);
    }
  }

  async function loadAudits() {
    const seq = ++auditsSeqRef.current;
    setAuditLoading(true);
    try {
      const res = await api.adminAuditLogs({
        page: auditPage,
        size: 20,
        q: appliedAuditQuery || undefined,
        action: auditAction || undefined,
        from: auditFrom || undefined,
        to: auditTo || undefined,
      });
      if (seq !== auditsSeqRef.current) return;
      setAuditError(null);
      setAudits(Array.isArray(res?.items) ? res.items : []);
      setAuditTotal(res?.total ?? 0);
    } catch (err) {
      if (seq !== auditsSeqRef.current) return;
      setAuditError(err instanceof Error ? err.message : "加载审计日志失败");
    } finally {
      if (seq === auditsSeqRef.current) setAuditLoading(false);
    }
  }

  async function loadTenants() {
    const seq = ++tenantsSeqRef.current;
    setTenantsLoading(true);
    setTenantsError(null);
    try {
      const res = await api.adminTenants({
        q: appliedTenantQuery || undefined,
        page: tenantPage,
        size: 20,
      });
      if (seq !== tenantsSeqRef.current) return;
      setTenants(Array.isArray(res?.items) ? res.items : []);
      setTenantTotal(res?.total ?? 0);
    } catch (err) {
      if (seq !== tenantsSeqRef.current) return;
      setTenantsError(err instanceof Error ? err.message : "加载租户列表失败");
    } finally {
      if (seq === tenantsSeqRef.current) setTenantsLoading(false);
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

  async function refreshHealth(silent = false) {
    if (!silent) setHealthRefreshing(true);
    try {
      const h = await api.adminHealth();
      setHealth(h);
      setHealthUpdatedAt(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
    } catch {
      // 健康探测失败不打断页面
    } finally {
      if (!silent) setHealthRefreshing(false);
    }
  }

  async function loadHealthAndConfig() {
    try {
      const [h, c] = await Promise.all([api.adminHealth(), api.adminConfig()]);
      setHealth(h);
      setConfig(c);
      setHealthUpdatedAt(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
    } catch {
      // 忽略健康数据加载失败
    }
  }

  async function loadOpsStatus() {
    setOpsLoading(true);
    setOpsError(null);
    try {
      setOpsStatus(await api.getAdminOpsStatus());
    } catch (err) {
      setOpsError(err instanceof Error ? err.message : "加载运行通道状态失败");
    } finally {
      setOpsLoading(false);
    }
  }

  async function loadGovernanceList(target: AdminUser) {
    setGovLoading(true);
    setGovError(null);
    try {
      const res = await api.listGovernanceConversations(target.id);
      setGovList(Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : []);
    } catch (err) {
      setGovError(err instanceof Error ? err.message : "加载用户会话失败");
    } finally {
      setGovLoading(false);
    }
  }

  function openGovernance(u: AdminUser) {
    setGovTarget(u);
    setGovList([]);
    setGovDeleteTraces(false);
    void loadGovernanceList(u);
  }

  async function handleDeleteGovernanceConversation() {
    if (!govDeleteTarget || !govTarget || govDeleteBusy) return;
    setGovDeleteBusy(true);
    try {
      await api.adminDeleteConversation(govDeleteTarget.id, govDeleteTraces);
      showToast(govDeleteTraces ? "已删除会话并清理关联链路记录" : "已删除会话（关联链路记录保留）", "success");
      setGovDeleteTarget(null);
      setGovDeleteTraces(false);
      await loadGovernanceList(govTarget);
      loadAudits();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除会话失败");
    } finally {
      setGovDeleteBusy(false);
    }
  }

  async function handleSendTestMail() {
    if (testMailBusy) return;
    setTestMailBusy(true);
    setTestMailResult(null);
    try {
      const res = await api.sendAdminTestMail();
      setTestMailResult({ sent: !!res?.sent, message: res?.message || (res?.sent ? "测试邮件已发送" : "测试邮件未发出") });
      showToast(res?.message || (res?.sent ? "测试邮件已发送" : "测试邮件发送失败"), res?.sent ? "success" : "error");
      await loadOpsStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "发送测试邮件失败";
      setTestMailResult({ sent: false, message: msg });
      showToast(msg, "error");
      await loadOpsStatus();
    } finally {
      setTestMailBusy(false);
    }
  }

  async function handleResetMailCircuit() {
    if (resetMailBusy) return;
    setResetMailBusy(true);
    try {
      const res = await api.resetMailCircuit();
      if (res && res.mail) setOpsStatus((prev) => (prev ? { ...prev, mail: res.mail! } : prev));
      await loadOpsStatus();
      showToast("邮件服务熔断状态已重置", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重置熔断状态失败");
    } finally {
      setResetMailBusy(false);
    }
  }

  async function handleScanOrphans() {
    if (orphansLoading) return;
    setOrphansLoading(true);
    setOrphansError(null);
    try {
      setOrphans(await api.scanDataOrphans());
      setCleanupResult(null);
    } catch (err) {
      setOrphansError(err instanceof Error ? err.message : "扫描孤儿数据失败");
    } finally {
      setOrphansLoading(false);
    }
  }

  async function handleCleanupOrphans() {
    if (cleanupOrphansBusy) return;
    setCleanupOrphansBusy(true);
    try {
      const res = await api.cleanupDataOrphans();
      setCleanupResult(res);
      setCleanupOrphansOpen(false);
      showToast("孤儿数据清理已完成", "success");
      await handleScanOrphans();
      loadUsers();
      loadTenants();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "清理孤儿数据失败");
    } finally {
      setCleanupOrphansBusy(false);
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
  }, [role, auditPage, appliedAuditQuery, auditAction, auditFrom, auditTo]);

  useEffect(() => {
    if (role !== "admin") return;
    loadTenants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, tenantPage, appliedTenantQuery]);

  useEffect(() => {
    if (role !== "admin") return;
    loadHealthAndConfig();
    void loadOpsStatus();
    api.me()
      .then((me) => setMyTenantId(typeof me?.tenantId === "number" ? me.tenantId : null))
      .catch(() => setMyTenantId(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  // 系统健康自动刷新（可配置间隔或关闭）
  useEffect(() => {
    if (role !== "admin" || healthInterval === 0) return;
    const timer = window.setInterval(() => {
      void refreshHealth(true);
    }, healthInterval * 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, healthInterval]);

  useEffect(() => {
    setSelectedUserIds((prev) => prev.filter((id) => users.some((u) => u.id === id)));
  }, [users]);

  // 弹窗支持 Esc 关闭（重置密码输入弹窗 / 结果弹窗）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (resetResult) {
        setResetResult(null);
        return;
      }
      if (resetTarget && !resetBusy) {
        setResetTarget(null);
        return;
      }
      if (createUserOpen && !cuBusy) setCreateUserOpen(false);
      if (importOpen && !importBusy) setImportOpen(false);
      if (detailTarget && !detailLoading) setDetailTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [resetResult, resetTarget, resetBusy, createUserOpen, cuBusy, importOpen, importBusy, detailTarget, detailLoading]);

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
    void loadOpsStatus();
  }

  async function handleBatchUsers() {
    if (!batchAction || selectedUserIds.length === 0 || batchBusy) return;
    const action = batchAction;
    setBatchBusy(true);
    try {
      const res = await api.adminBatchUsers(action, selectedUserIds);
      const skipped = Array.isArray(res?.skipped) ? res.skipped : [];
      const actionText = action === "delete" ? "批量删除" : action === "disable" ? "批量禁用" : "批量启用";
      setBatchResult({ actionText, affected: res?.affected ?? 0, skipped });
      showToast(`批量操作完成：成功 ${res?.affected ?? 0} 个`, skipped.length > 0 ? "info" : "success");
      setBatchAction(null);
      setSelectedUserIds([]);
      loadUsers();
      loadStats();
      loadTrend();
      loadAudits();
      loadTenants();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "批量操作失败");
    } finally {
      setBatchBusy(false);
    }
  }

  function validateConfig(next: { minScore: number; rateLimitPerMinute: number; traceRetentionDays?: number }) {
    const errors: { minScore?: string; rateLimit?: string; traceRetention?: string } = {};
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
    if (next.traceRetentionDays !== undefined) {
      const d = next.traceRetentionDays;
      if (!Number.isFinite(d) || !Number.isInteger(d) || d < 1 || d > 365) {
        errors.traceRetention = "链路记录保留天数须为 1–365 的整数";
      }
    }
    return errors;
  }

  async function handleSaveConfig() {
    if (!config) return;
    const errors = validateConfig(config);
    setConfigErrors(errors);
    if (Object.keys(errors).length > 0) {
      showToast(errors.minScore || errors.rateLimit || errors.traceRetention || "配置参数超出允许范围，未保存（越界参数后端返回 400，非资源冲突）", "error");
      return;
    }
    setConfigSaving(true);
    try {
      const updated = await api.adminUpdateConfig({
        minScore: config.minScore,
        rateLimitPerMinute: config.rateLimitPerMinute,
        traceRetentionDays: config.traceRetentionDays ?? 30,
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

  function actionLabel(action: string): string {
    return getAuditActionLabel(action, language === "en" ? "en" : "zh");
  }

  function targetTypeLabel(targetType?: string | null): string {
    if (!targetType) return "-";
    if (language === "en") return TARGET_TYPE_LABELS_EN[targetType] ?? TARGET_TYPE_LABELS[targetType] ?? targetType;
    return TARGET_TYPE_LABELS[targetType] ?? targetType;
  }

  async function handleExportAudits() {
    try {
      const res = await api.adminAuditLogs({
        page: 1,
        size: 500,
        q: appliedAuditQuery || undefined,
        action: auditAction || undefined,
        from: auditFrom || undefined,
        to: auditTo || undefined,
      });
      const list = res.items ?? [];
      if (list.length === 0) {
        showToast("暂无可导出的审计记录", "error");
        return;
      }
      const tz = localTimezoneLabel();
      const header = `时间(本地时间 ${tz}),操作人,动作,对象类型,对象ID,详情,动作代码`;
      const rows = list.map((a) =>
        csvLine([
          formatExportTime(a.createdAt),
          a.actorName ?? "",
          actionLabel(a.action),
          targetTypeLabel(a.targetType),
          a.targetId ?? "",
          translateAuditDetail(normalizeAuditDetail(a.action, a.detail), language === "en" ? "en" : "zh"),
          a.action,
        ])
      );
      const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const filename = `nexusrag-audit-logs-${localDateStamp()}.csv`;
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      showToast(`已导出 ${list.length} 条审计记录（时间按本地时区 ${tz}）：${filename}（浏览器默认下载目录）`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "导出失败");
    }
  }

  /** 导出用户列表（按当前搜索/角色筛选，分批拉取全量） */
  async function handleExportUsers() {
    if (exportingUsers) return;
    setExportingUsers(true);
    try {
      const all: AdminUser[] = [];
      let exportPage = 1;
      let exportTotal = Number.POSITIVE_INFINITY;
      while (all.length < exportTotal && exportPage <= 100) {
        const res = await api.adminListUsers({
          q: appliedQuery || undefined,
          role: roleFilter || undefined,
          page: exportPage,
          size: 100,
        });
        const items = Array.isArray(res?.items) ? res.items : [];
        all.push(...items);
        exportTotal = res?.total ?? all.length;
        if (items.length === 0) break;
        exportPage += 1;
      }
      if (all.length === 0) {
        showToast("暂无可导出的用户", "error");
        return;
      }
      const tz = localTimezoneLabel();
      const header = `ID,用户名,邮箱,全局角色,状态,租户ID,最后登录(本地时间 ${tz}),创建时间(本地时间 ${tz})`;
      const rows = all.map((u) =>
        csvLine([
          u.id,
          u.username,
          u.email ?? "",
          roleLabel(u.role),
          u.disabled ? "已禁用" : "正常",
          u.tenantId,
          formatExportTime(u.lastLoginAt),
          formatExportTime(u.createdAt),
        ])
      );
      const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const filename = `nexusrag-users-${localDateStamp()}.csv`;
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      showToast(`已导出 ${all.length} 个用户（时间按本地时区 ${tz}）：${filename}（浏览器默认下载目录）`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "导出用户失败");
    } finally {
      setExportingUsers(false);
    }
  }

  async function handleConfirmReset() {
    if (!resetTarget || resetBusy) return;
    const user = resetTarget;
    const custom = resetPasswordInput.trim();
    if (custom) {
      const pwdErr = passwordStrengthError(custom);
      if (pwdErr) {
        setResetError(pwdErr);
        return;
      }
    }
    setResetBusy(true);
    setResetError("");
    setBusyUserId(user.id);
    try {
      const res = await api.adminResetPassword(user.id, custom || undefined);
      setCopiedTemp(false);
      setResetResult(res);
      setResetTarget(null);
      setResetPasswordInput("");
      loadAudits();
      showToast(custom ? `用户「${user.username}」密码已重置为自定义密码` : `已为用户「${user.username}」生成临时密码`, "success");
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "重置密码失败");
    } finally {
      setResetBusy(false);
      setBusyUserId(null);
    }
  }

  async function handleCopyTempPassword() {
    if (!resetResult?.tempPassword) return;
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
    if (!disableTarget.disabled && disableTarget.tenantRole === "OWNER") {
      showToast(OWNER_DISABLE_TIP, "error");
      setDisableTarget(null);
      return;
    }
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
      // B1：删除用户可能清理租户，租户视图需同步刷新
      loadTenants();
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
      csvLine([t.date, t.users, t.docs, t.conversations, t.messages, t.traces])
    );
    const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const filename = `nexusrag-usage-trend-${trendDays}d-${localDateStamp()}.csv`;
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

  function openCreateUserModal() {
    setCuUsername("");
    setCuPassword("");
    setCuEmail("");
    setCuRole("user");
    setCuTenantId(myTenantId != null ? String(myTenantId) : "");
    setCuError("");
    setCreateUserOpen(true);
  }

  async function handleCreateUser() {
    if (cuBusy) return;
    const en = language === "en";
    const uErr = usernameError(cuUsername);
    if (uErr) { setCuError(en ? "Username must be 2–32 chars (letters, digits, _ . - or Chinese characters)" : uErr); return; }
    const pErr = passwordStrengthError(cuPassword);
    if (pErr) { setCuError(en ? "Password must be 6–128 characters and contain both letters and numbers" : pErr); return; }
    const email = cuEmail.trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setCuError(en ? "Invalid email format" : "邮箱格式不正确");
      return;
    }
    let tenantId: number | undefined;
    if (cuTenantId.trim() !== "") {
      const tid = Number(cuTenantId.trim());
      if (!Number.isInteger(tid) || tid < 1) {
        setCuError(en ? "Tenant ID must be a positive integer" : "租户 ID 需为正整数");
        return;
      }
      tenantId = tid;
    }
    setCuBusy(true);
    setCuError("");
    try {
      await createAdminUser({
        username: cuUsername.trim(),
        password: cuPassword,
        ...(email ? { email } : {}),
        role: cuRole,
        ...(tenantId !== undefined ? { tenantId } : {}),
      });
      setCreateUserOpen(false);
      showToast(en ? `User "${cuUsername.trim()}" created` : `用户「${cuUsername.trim()}」已创建`, "success");
      loadUsers();
      loadStats();
      loadAudits();
    } catch (err) {
      // 展示服务端具体错误（用户名冲突、租户权限等）
      setCuError(err instanceof Error ? err.message : (en ? "Failed to create user" : "创建用户失败"));
    } finally {
      setCuBusy(false);
    }
  }

  async function handleBatchImport() {
    if (importBusy) return;
    const en = language === "en";
    const parsed = parseBatchImportText(importText);
    if (parsed.users.length === 0) {
      showToast(parsed.errors[0] || (en ? "Please enter users to import" : "请输入待导入用户数据"), "error");
      return;
    }
    if (parsed.errors.length > 0) {
      showToast(en ? `Fix ${parsed.errors.length} invalid row(s) before importing` : `存在 ${parsed.errors.length} 行格式错误，请先修正后再导入`, "error");
      return;
    }
    setImportBusy(true);
    try {
      const res = await batchImportAdminUsers(parsed.users);
      const failed = Array.isArray(res?.failed) ? res.failed : [];
      setImportResult({ created: Number(res?.created ?? 0), failed });
      if ((res?.created ?? 0) > 0) {
        loadUsers();
        loadStats();
        loadAudits();
      }
      showToast(
        en ? `Imported ${res?.created ?? 0} user(s), ${failed.length} failed` : `导入完成：成功 ${res?.created ?? 0} 个，失败 ${failed.length} 个`,
        failed.length > 0 ? "info" : "success"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : (en ? "Batch import failed" : "批量导入失败"), "error");
    } finally {
      setImportBusy(false);
    }
  }

  async function loadUserDetail(u: AdminUser) {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await getAdminUserDetail(u.id);
      setDetailData(res && typeof res === "object" ? res : null);
    } catch (err) {
      setDetailData(null);
      setDetailError(err instanceof Error ? err.message : (language === "en" ? "Failed to load user detail" : "加载用户详情失败"));
    } finally {
      setDetailLoading(false);
    }
  }

  function openUserDetail(u: AdminUser) {
    setDetailTarget(u);
    setDetailData(null);
    setDetailError(null);
    void loadUserDetail(u);
  }

  function roleLabel(value?: string | null): string {
    const en = language === "en";
    const map: Record<string, string> = en
      ? { user: "User", admin: "Admin", OWNER: "Owner", ADMIN: "Admin", MEMBER: "Member", VIEWER: "Viewer" }
      : { user: "普通用户", admin: "管理员", OWNER: "所有者", ADMIN: "管理员", MEMBER: "成员", VIEWER: "只读成员" };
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

  // P1-05：统计字段缺失时显示「-」，不显示 undefined/NaN
  const statItems = stats
    ? [
        { label: "用户数", value: safeNum(stats.userCount) ?? "-" },
        { label: "租户数", value: safeNum(stats.tenantCount) ?? "-" },
        { label: "知识库", value: safeNum(stats.kbCount) ?? "-" },
        { label: "文档总数", value: safeNum(stats.docCount) ?? "-" },
        { label: "已就绪文档", value: safeNum(stats.readyDocCount) ?? "-" },
        { label: "分块总数", value: safeNum(stats.chunkCount) ?? "-" },
        { label: "对话数", value: safeNum(stats.conversationCount) ?? "-" },
        { label: "消息数", value: safeNum(stats.messageCount) ?? "-" },
        { label: "RAG Traces", value: safeNum(stats.traceCount) ?? "-" },
        { label: "MCP 工具", value: safeNum(stats.mcpToolCount) ?? "-" },
        { label: "回答点赞", value: safeNum(stats.likeCount) ?? "-" },
        { label: "回答点踩", value: safeNum(stats.dislikeCount) ?? "-" },
      ]
    : [];

  const rangeItems = stats
    ? [
        { label: "新增用户", value: safeNum(stats.rangeNewUserCount) ?? "-" },
        { label: "新增文档", value: safeNum(stats.rangeDocCount) ?? "-" },
        { label: "新增对话", value: safeNum(stats.rangeConversationCount) ?? "-" },
        { label: "新增消息", value: safeNum(stats.rangeMessageCount) ?? "-" },
        { label: "新增 Traces", value: safeNum(stats.rangeTraceCount) ?? "-" },
      ]
    : [];

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const auditTotalPages = Math.max(1, Math.ceil(auditTotal / 20));
  // P1-05：趋势点字段缺失时按 0 兜底，避免 Math.max(undefined)=NaN 传导到柱高与 Y 轴刻度
  const trendMax = Math.max(1, ...trend.map((t) => Math.max(safeNum(t.messages) ?? 0, safeNum(t.traces) ?? 0)));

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
                  {language === "en"
                    ? (opt.value === "all" ? "All time" : opt.value === "7d" ? "Last 7 days" : "Last 30 days")
                    : opt.label}
                </button>
              ))}
            </div>
          </div>
          {statsLoading && (
            <p className={`text-[11px] flex items-center gap-1.5 ${subtleText}`} role="status">
              <RefreshCw className="w-3 h-3 animate-spin" />
              {language === "en"
                ? "Loading usage stats for the selected range…"
                : `正在加载「${RANGE_OPTIONS.find((opt) => opt.value === statsRange)?.label}」用量统计，请稍候...`}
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
                {language === "en"
                  ? `${statsRange === "all" ? "All time (all-time)" : statsRange === "7d" ? "Last 7 days" : "Last 30 days"} · New`
                  : `${RANGE_OPTIONS.find((opt) => opt.value === statsRange)?.label || "全部时间"}${statsRange === "all" ? "（累计）" : "范围内"}新增`}
              </span>
              <span className={`text-[10px] ${subtleText}`}>
                {language === "en"
                  ? "Note: top cards show all-time totals; cards below count only new items in the selected window"
                  : "口径：上方为全库累计值；此处仅统计所选时间范围内的新增数据（「全部时间」即开站至今累计新增）"}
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <HeartPulse className="w-4 h-4 text-[#2563EB]" />
              系统健康与运行时配置
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {healthUpdatedAt && (
                <span className={`tabular-nums ${subtleText}`}>更新于 {healthUpdatedAt}</span>
              )}
              <select
                value={healthInterval}
                onChange={(e) => setHealthInterval(Number(e.target.value) as 0 | 30 | 60)}
                aria-label="健康状态自动刷新间隔"
                className="px-2 py-1 rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              >
                <option value={0}>自动刷新：关闭</option>
                <option value={30}>每 30 秒自动刷新</option>
                <option value={60}>每 60 秒自动刷新</option>
              </select>
              <button
                type="button"
                onClick={() => void refreshHealth()}
                disabled={healthRefreshing}
                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] inline-flex items-center gap-1 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${healthRefreshing ? "animate-spin" : ""}`} />
                刷新健康
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>数据库</div>
              <div className={`mt-0.5 font-semibold ${health?.dbUp == null ? subtleText : health.dbUp ? "text-[#059669]" : "text-[#DC2626]"}`}>
                {health ? (health.dbUp === true ? "正常" : health.dbUp === false ? "异常" : "-") : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>{language === "en" ? "Process uptime" : "进程运行"}</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {health ? formatUptime(health.uptimeSeconds, language === "en" ? "en" : "zh") : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>请求 / 失败</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {health && safeNum(health.totalRequests) != null
                  ? `${safeNum(health.totalRequests)} / ${safeNum(health.failedRequests) ?? "-"}`
                  : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>失败率</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {health && safeNum(health.failureRate) != null
                  ? `${(safeNum(health.failureRate)! * 100).toFixed(2)}%`
                  : "-"}
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className={subtleText}>{language === "en" ? "Avg search latency (24h)" : "24h 平均检索耗时"}</div>
              {(() => {
                const rawCount = health?.traceCount24h;
                const sampleCount = Number.isFinite(Number(rawCount)) ? Number(rawCount) : 0;
                // P3-6：无样本（traceCount24h=0，或未返回但 avgLatencyMs24h=0）时不显示误导性的 0 ms
                const hasSamples = health
                  ? (rawCount != null ? sampleCount > 0 : Number(health.avgLatencyMs24h) > 0)
                  : false;
                return (
                  <>
                    <div className="mt-0.5 font-semibold tabular-nums">
                      {!health || safeNum(health.avgLatencyMs24h) == null || !hasSamples
                        ? (language === "en" ? "— / No data" : "暂无数据 / —")
                        : `${safeNum(health.avgLatencyMs24h)} ms`}
                    </div>
                    {health && (
                      <div className={`text-[10px] mt-0.5 tabular-nums ${subtleText}`}>
                        {language === "en" ? `24h samples: ${sampleCount}` : `24h 样本数：${sampleCount}`}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
          {health && Object.keys(health.failedByPath ?? {}).length > 0 && (
            <div className={`text-[11px] ${subtleText}`}>
              失败路径 Top：{Object.entries(health.failedByPath).slice(0, 3).map(([p, c]) => `${p}×${c}`).join(" · ")}
            </div>
          )}
          {config && (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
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
                    setConfigErrors(validateConfig(next));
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
                    setConfigErrors(validateConfig(next));
                  }}
                  className={`w-full px-2 py-1.5 text-xs rounded-lg bg-transparent border focus:outline-none focus:border-[#2563EB] tabular-nums ${
                    configErrors.rateLimit ? "border-[#DC2626]" : "border-slate-300 dark:border-slate-700"
                  }`}
                />
                {configErrors.rateLimit && (
                  <p role="alert" className="text-[11px] text-[#DC2626]">{configErrors.rateLimit}</p>
                )}
              </label>
              <label className="text-[11px] space-y-1 block">
                <span className={subtleText}>链路记录保留天数（1–365）</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  value={Number.isFinite(config.traceRetentionDays ?? 30) ? (config.traceRetentionDays ?? 30) : ""}
                  aria-invalid={configErrors.traceRetention ? true : undefined}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const next = { ...config, traceRetentionDays: raw === "" ? NaN : Number(raw) };
                    setConfig(next);
                    setConfigErrors(validateConfig(next));
                  }}
                  className={`w-full px-2 py-1.5 text-xs rounded-lg bg-transparent border focus:outline-none focus:border-[#2563EB] tabular-nums ${
                    configErrors.traceRetention ? "border-[#DC2626]" : "border-slate-300 dark:border-slate-700"
                  }`}
                />
                {configErrors.traceRetention && (
                  <p role="alert" className="text-[11px] text-[#DC2626]">{configErrors.traceRetention}</p>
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

        {/* 运行通道与外部集成真实状态（C-01 / C-11） */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Server className="w-4 h-4 text-[#2563EB]" />
              运行通道与集成状态
            </h2>
            <button
              type="button"
              onClick={() => void loadOpsStatus()}
              disabled={opsLoading}
              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${opsLoading ? "animate-spin" : ""}`} />
              刷新状态
            </button>
          </div>
          <p className={`text-[11px] ${subtleText}`}>以下状态实时读取服务端运行时配置与熔断器，不以静态配置文案替代真实可用性。</p>
          {opsError && (
            <div role="alert" className="text-xs text-[#DC2626] flex items-center gap-3">
              <span>运行通道状态加载失败：{opsError}</span>
              <button type="button" onClick={() => void loadOpsStatus()} className="px-2 py-0.5 rounded-lg border border-[#DC2626]/40">重试</button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className={`p-3 rounded-xl border space-y-2 ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className="flex items-center justify-between">
                <span className="font-medium inline-flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" />邮件服务（SMTP）</span>
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                  !opsStatus?.mail ? "bg-slate-500/15 text-slate-400"
                  : opsStatus.mail.available && safeNum(opsStatus.mail.cooldownRemainingSec)! <= 0 ? "bg-[#059669]/15 text-[#059669]"
                  : "bg-[#D97706]/15 text-[#D97706]"
                }`}>
                  {!opsStatus?.mail
                    ? "读取中…"
                    : safeNum(opsStatus.mail.cooldownRemainingSec)! > 0
                    ? `熔断冷却中（剩余 ${safeNum(opsStatus.mail.cooldownRemainingSec)} 秒）`
                    : opsStatus.mail.available
                    ? "正常可用"
                    : "当前不可用"}
                </span>
              </div>
              <div className={subtleText}>
                SMTP 配置：{opsStatus?.mail ? (opsStatus.mail.configured ? "已配置" : "未配置（邀请/找回邮件无法发出，请用复制链接方式）") : "…"}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSendTestMail}
                  disabled={testMailBusy || !opsStatus}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] disabled:opacity-50"
                  title={opsStatus?.mail && !opsStatus.mail.configured ? "后端未配置 SMTP，点击可查看服务端返回的具体原因" : "向管理员邮箱发送测试邮件"}
                >
                  {testMailBusy ? "发送中…" : "发送测试邮件"}
                </button>
                <button
                  type="button"
                  onClick={handleResetMailCircuit}
                  disabled={resetMailBusy}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] disabled:opacity-50"
                >
                  {resetMailBusy ? "重置中…" : "重置熔断状态"}
                </button>
              </div>
              {testMailResult && (
                <p role="status" className={`text-[11px] leading-relaxed ${testMailResult.sent ? "text-[#059669]" : "text-[#D97706]"}`}>
                  {testMailResult.sent ? "发送成功：" : "结果："}{testMailResult.message}
                </p>
              )}
            </div>

            <div className={`p-3 rounded-xl border space-y-1.5 ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className="font-medium">{language === "en" ? "Reranking engine" : "重排引擎"}</div>
              <div className={`text-[11px] font-semibold ${opsStatus?.rerank?.externalEnabled ? "text-[#059669]" : "text-[#D97706]"}`}>
                {opsStatus?.rerank
                  ? opsStatus.rerank.externalEnabled
                    ? (language === "en" ? "External semantic reranker enabled" : "外部语义重排模型已启用")
                    : (language === "en" ? "Lexical fallback active (no external reranker configured)" : "词法重排兜底（未配置外部语义重排模型）")
                  : (language === "en" ? "Loading…" : "读取中…")}
              </div>
              <div className={`text-[11px] ${subtleText} flex flex-wrap items-center gap-x-1.5 gap-y-0.5`}>
                <span>
                  {opsStatus?.rerank
                    ? opsStatus.rerank.mode === "external"
                      ? (language === "en" ? "Mode: Cross-encoder (external semantic rerank)" : "模式：cross-encoder 外部语义重排")
                      : (language === "en" ? "Mode: Lexical fallback (no external reranker)" : "模式：词法兜底（非外部语义重排）")
                    : (language === "en" ? "Mode: …" : "模式：…")}
                </span>
                {opsStatus?.rerank.model ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{language === "en" ? "Model:" : "模型："}</span>
                    <code className="font-mono text-[11px] break-all">{opsStatus.rerank.model}</code>
                  </>
                ) : null}
              </div>
              {opsStatus?.rerank && !opsStatus.rerank.externalEnabled && (
                <p className="text-[11px] leading-relaxed text-[#D97706]">
                  {language === "en"
                    ? "Using keyword overlap and vector fusion scores for lexical fallback; precision is not equivalent to cross-encoder semantic reranking."
                    : "当前使用关键词重叠与向量融合分进行词法兜底重排，不等同于 cross-encoder 语义重排精度。"}
                </p>
              )}
            </div>

            <div className={`p-3 rounded-xl border space-y-1.5 ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
              <div className="font-medium">{language === "en" ? "Cloud instance status" : "云端实例运行状态"}</div>
              <div className="text-sm font-semibold tabular-nums">
                {opsStatus?.instance
                  ? language === "en"
                    ? `Uptime: ${formatUptime(opsStatus.instance.uptimeSeconds, "en")}`
                    : `已运行 ${formatUptime(opsStatus.instance.uptimeSeconds, "zh")}`
                  : (language === "en" ? "Loading…" : "读取中…")}
              </div>
              {opsStatus?.instance.note && (
                <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                  {language === "en"
                    ? (opsStatus.instance.note.includes("免费实例") || opsStatus.instance.note.includes("休眠")
                      ? "Free instances may sleep and are not guaranteed to remain always-on without an external keep-alive service."
                      : opsStatus.instance.note)
                    : opsStatus.instance.note}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* 数据治理：孤儿数据巡检与幂等清理 */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Database className="w-4 h-4 text-[#2563EB]" />
              数据治理（孤儿数据巡检）
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleScanOrphans()}
                disabled={orphansLoading}
                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] disabled:opacity-50"
              >
                {orphansLoading ? "扫描中…" : "扫描孤儿数据"}
              </button>
              <button
                type="button"
                onClick={() => setCleanupOrphansOpen(true)}
                className="px-2.5 py-1 rounded-lg border border-[#DC2626]/40 text-[#DC2626] text-[11px] hover:bg-[#DC2626]/10"
              >
                清理孤儿数据
              </button>
            </div>
          </div>
          <p className={`text-[11px] ${subtleText}`}>
            仅检测父记录确实不存在的悬空引用（如知识库已删除但子表 kb_id 未清、会话已删除但 Trace 仍挂旧 conversation_id、孤儿评估与批次）。扫描只读不修改数据；清理操作幂等执行。
          </p>
          {orphansError && (
            <div role="alert" className="text-xs text-[#DC2626]">扫描失败：{orphansError}（已有结果保留在下方）</div>
          )}
          {orphans ? (
            (() => {
              const entries = Object.entries(ORPHAN_SCAN_LABELS).map(([k, label]) => ({ label, count: Number(orphans[k] ?? 0) || 0 }));
              const totalCount = entries.reduce((acc, e) => acc + e.count, 0);
              return (
                <div className={`rounded-xl border p-3 space-y-2 ${darkMode ? "border-slate-800 bg-[#0F172A]/50" : "border-slate-200 bg-[#F8FAFC]"}`}>
                  <div className="text-xs font-medium">{totalCount === 0 ? "未发现孤儿数据" : `共检测到 ${totalCount} 条悬空/孤儿数据`}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
                    {entries.map((e) => (
                      <div key={e.label} className="flex items-center justify-between gap-2">
                        <span className={subtleText}>{e.label}</span>
                        <span className={`tabular-nums font-semibold ${e.count > 0 ? "text-[#D97706]" : subtleText}`}>{e.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()
          ) : (
            <p className={`text-[11px] ${subtleText}`}>尚未执行扫描；可点击「扫描孤儿数据」查看实时统计。</p>
          )}
          {cleanupResult && (
            <div className={`rounded-xl border p-3 space-y-1 text-[11px] ${darkMode ? "border-slate-800 bg-[#0F172A]/50" : "border-slate-200 bg-[#F8FAFC]"}`}>
              <div className="font-medium text-xs">上次清理结果（实际执行计数）</div>
              {Object.entries(ORPHAN_CLEAN_LABELS).map(([k, label]) => (
                <div key={k} className="flex items-center justify-between">
                  <span className={subtleText}>{label}</span>
                  <span className="tabular-nums font-semibold">{Number(cleanupResult[k] ?? 0) || 0}</span>
                </div>
              ))}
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

          {trendLoading && trend.length > 0 && (
            <p className={`text-[11px] flex items-center gap-1.5 ${subtleText}`} role="status">
              <RefreshCw className="w-3 h-3 animate-spin" />
              正在切换统计范围...
            </p>
          )}
          {trendLoading && trend.length === 0 ? (
            <div className="flex gap-2" role="status" aria-label="加载趋势...">
              <div className="h-28 w-6 rounded bg-slate-500/10 animate-pulse shrink-0" />
              <div className="flex-1 flex items-end gap-1.5 h-36">
                {Array.from({ length: 14 }).map((_, idx) => (
                  <div key={idx} className="flex-1 min-w-[16px] h-28 flex items-end justify-center">
                    <div
                      className="w-4 rounded-t bg-slate-500/20 animate-pulse"
                      style={{ height: `${25 + ((idx * 37) % 65)}%` }}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : trend.length === 0 ? (
            <p className={`text-xs py-6 text-center ${subtleText}`}>暂无趋势数据</p>
          ) : (
            <div className={`flex gap-2 transition-opacity ${trendLoading ? "opacity-50" : ""}`}>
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
                          style={{ height: `${Math.max(2, ((safeNum(t.messages) ?? 0) / trendMax) * 100)}%` }}
                        />
                        <div
                          className="w-2 rounded-t bg-[#059669]/80"
                          style={{ height: `${Math.max(2, ((safeNum(t.traces) ?? 0) / trendMax) * 100)}%` }}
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
          <AsyncListState
            loading={tenantsLoading}
            error={tenantsError}
            hasData={tenants.length > 0}
            isEmpty={tenants.length === 0}
            onRetry={() => void loadTenants()}
            emptyNode={<p className={`text-xs py-3 text-center ${subtleText}`}>暂无租户数据</p>}
          >
          <div>
          <p className={`text-[11px] md:hidden ${subtleText}`}>左右滑动查看完整列</p>
          <div className={`overflow-x-auto transition-opacity ${tenantsLoading && tenants.length > 0 ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[620px] text-left text-xs">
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
                {tenants.map((t) => (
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
                  ))}
              </tbody>
            </table>
          </div>
          </div>
          </AsyncListState>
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
              <button
                type="button"
                onClick={openCreateUserModal}
                className="px-2.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {language === "en" ? "New user" : "新建用户"}
              </button>
              <button
                type="button"
                onClick={() => { setImportOpen(true); setImportResult(null); }}
                className="px-2.5 py-1.5 rounded-lg border border-[#2563EB]/40 text-[#2563EB] hover:bg-[#2563EB]/10 text-[11px] inline-flex items-center gap-1.5 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                {language === "en" ? "Bulk import" : "批量导入"}
              </button>
              <button
                type="button"
                onClick={() => void handleExportUsers()}
                disabled={exportingUsers || usersLoading}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1.5 disabled:opacity-50"
                title="按当前筛选条件导出全部用户（CSV，时间为本地时区）"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingUsers ? "导出中..." : "导出 CSV"}
              </button>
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

          {batchResult && (
            <div role="status" className={`p-3 rounded-xl border text-xs space-y-1 ${batchResult.skipped.length > 0 ? "border-[#D97706]/40 bg-[#D97706]/10" : "border-[#059669]/30 bg-[#059669]/10"}`}>
              <div className="flex items-center justify-between gap-2 font-medium">
                <span>{language === "en"
                  ? `${batchResult.actionText} result: ${batchResult.affected} succeeded${batchResult.skipped.length > 0 ? `, ${batchResult.skipped.length} skipped` : ""}`
                  : `${batchResult.actionText}结果：成功 ${batchResult.affected} 个${batchResult.skipped.length > 0 ? `，跳过 ${batchResult.skipped.length} 个` : ""}`}</span>
                <button type="button" onClick={() => setBatchResult(null)} className="text-[11px] font-normal underline">关闭</button>
              </div>
              {batchResult.skipped.length > 0 && (
                <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                  {batchResult.skipped.map((r, idx) => <li key={`skip-${idx}`}>{r}</li>)}
                </ul>
              )}
            </div>
          )}
          <AsyncListState
            loading={usersLoading}
            error={usersError}
            hasData={users.length > 0}
            isEmpty={users.length === 0}
            onRetry={() => void loadUsers()}
            loadingNode={
              <div className="space-y-2.5 py-3" role="status" aria-label="加载用户列表">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div key={`user-skeleton-${idx}`} className="flex items-center gap-3">
                    <span className="h-3.5 w-3.5 rounded bg-slate-500/20 animate-pulse shrink-0" />
                    <span className="h-3.5 flex-1 rounded bg-slate-500/20 animate-pulse" />
                    <span className="h-3.5 w-24 rounded bg-slate-500/20 animate-pulse shrink-0" />
                    <span className="h-3.5 w-16 rounded bg-slate-500/20 animate-pulse shrink-0" />
                  </div>
                ))}
              </div>
            }
            emptyNode={
              <p className={`text-xs py-4 text-center ${subtleText}`}>
                {appliedQuery || roleFilter ? "没有匹配的用户" : "暂无用户数据"}
              </p>
            }
          >
            <div>
              <p className={`text-[11px] md:hidden ${subtleText}`}>左右滑动查看完整列</p>
              <div className={`overflow-x-auto transition-opacity ${usersLoading ? "opacity-60" : ""}`}>
                <table className="w-full min-w-[720px] text-left text-xs">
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
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openUserDetail(u)}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                              title={language === "en" ? "View user details and stats" : "查看用户详情、统计与最近活动"}
                            >
                              <Eye className="w-3 h-3" />
                              {language === "en" ? "Details" : "详情"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(u);
                                setResetPasswordInput("");
                                setResetError("");
                              }}
                              disabled={busyUserId === u.id}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1 transition-colors disabled:opacity-50 whitespace-nowrap"
                              title={busyUserId === u.id ? "正在处理该账号操作，请稍候" : "重置密码（可自定义或自动生成临时密码）"}
                            >
                              <KeyRound className="w-3 h-3" />
                              重置
                            </button>
                            <button
                              type="button"
                              onClick={() => setDisableTarget(u)}
                              disabled={busyUserId === u.id || u.username === username || (!u.disabled && u.tenantRole === "OWNER")}
                              className={`px-2 py-1 rounded-lg border text-[11px] transition-colors disabled:opacity-40 ${
                                u.disabled
                                  ? "border-[#059669]/50 text-[#059669] hover:bg-[#059669]/10"
                                  : "border-slate-300 dark:border-slate-700 hover:border-[#D97706]"
                              }`}
                              title={u.disabled ? "启用账号" : u.username === username ? "不能禁用当前登录账号，请先使用其他管理员账号操作" : u.tenantRole === "OWNER" ? OWNER_DISABLE_TIP : "禁用账号"}
                            >
                              {u.disabled ? "启用" : "禁用"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              disabled={busyUserId === u.id || u.role === "admin" || u.username === username}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#DC2626] hover:text-[#DC2626] text-[11px] inline-flex items-center gap-1 transition-colors disabled:opacity-30 whitespace-nowrap"
                              title={
                                u.role === "admin"
                                  ? "管理员账号需先降级后才能删除"
                                  : u.username === username
                                  ? "不能删除当前登录账号"
                                  : "删除用户（需输入用户名确认）"
                              }
                              aria-label={`删除用户 ${u.username}`}
                            >
                              <Trash2 className="w-3 h-3" />
                              删除
                            </button>
                            <button
                              type="button"
                              onClick={() => openGovernance(u)}
                              disabled={myTenantId != null && u.tenantId !== myTenantId}
                              title={
                                myTenantId != null && u.tenantId !== myTenantId
                                  ? `该用户属于租户 #${u.tenantId}，会话治理仅可管理您所属租户（#${myTenantId}）下的会话`
                                  : "会话治理：查看并管理该用户在当前租户下的会话（仅元数据与删除，不读取消息正文）"
                              }
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] whitespace-nowrap transition-colors disabled:opacity-30"
                            >
                              会话治理
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className={`text-[11px] ${subtleText}`}>
                规则说明：保护规则——操作者本人、最后一位启用的平台管理员与租户所有者不可直接禁用（相关按钮已置灰），批量禁用会自动跳过这些账号并在上方结果中逐条列出原因；管理员账号需先降级后才能删除。
              </p>

            </div>
          </AsyncListState>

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
                <option value="">{language === "en" ? "All actions" : "全部动作"}</option>
                {(auditAction && !AUDIT_FILTER_ACTIONS.includes(auditAction)
                  ? [auditAction, ...AUDIT_FILTER_ACTIONS]
                  : AUDIT_FILTER_ACTIONS
                ).map((key) => (
                  <option key={key} value={key}>
                    {actionLabel(key)}
                  </option>
                ))}
              </select>
              <label className={`inline-flex items-center gap-1 text-[11px] ${subtleText}`}>
                起
                <input
                  type="date"
                  value={auditFrom}
                  max={auditTo || undefined}
                  onChange={(e) => { setAuditFrom(e.target.value); setAuditPage(1); }}
                  aria-label="审计开始日期"
                  className="px-1.5 py-1 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
              </label>
              <label className={`inline-flex items-center gap-1 text-[11px] ${subtleText}`}>
                止
                <input
                  type="date"
                  value={auditTo}
                  min={auditFrom || undefined}
                  onChange={(e) => { setAuditTo(e.target.value); setAuditPage(1); }}
                  aria-label="审计结束日期（含当天）"
                  title="包含所选结束日期当天的全部记录"
                  className="px-1.5 py-1 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
              </label>
              {(auditFrom || auditTo) && (
                <button
                  type="button"
                  onClick={() => { setAuditFrom(""); setAuditTo(""); setAuditPage(1); }}
                  className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB]"
                >
                  清除日期
                </button>
              )}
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
          <AsyncListState
            loading={auditLoading}
            error={auditError}
            hasData={audits.length > 0}
            isEmpty={audits.length === 0}
            onRetry={() => void loadAudits()}
            loadingNode={
              <div className="space-y-2.5 py-3" role="status" aria-label="加载审计日志">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={`audit-skeleton-${idx}`} className="flex items-center gap-3">
                    <span className="h-3.5 w-28 rounded bg-slate-500/20 animate-pulse shrink-0" />
                    <span className="h-3.5 w-16 rounded bg-slate-500/20 animate-pulse shrink-0" />
                    <span className="h-3.5 flex-1 rounded bg-slate-500/20 animate-pulse" />
                  </div>
                ))}
              </div>
            }
            emptyNode={<p className={`text-xs py-4 text-center ${subtleText}`}>{auditFrom || auditTo || appliedAuditQuery || auditAction ? "没有匹配的审计记录" : "暂无审计记录"}</p>}
          >
            <div>
              <p className={`text-[11px] md:hidden ${subtleText}`}>左右滑动查看完整列</p>
              <div className={`overflow-x-auto transition-opacity ${auditLoading ? "opacity-60" : ""}`}>
                <table className="w-full min-w-[600px] text-left text-xs">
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
                    {audits.map((a) => {
                      const detailText = translateAuditDetail(normalizeAuditDetail(a.action, a.detail), language === "en" ? "en" : "zh");
                      return (
                      <tr key={a.id} className="hover:bg-slate-500/5 transition-colors">
                        <td className={`py-2 pr-3 whitespace-nowrap tabular-nums ${subtleText}`}>
                          {formatTime(a.createdAt)}
                        </td>
                        <td className="py-2 pr-3">{a.actorName || "-"}</td>
                        <td className="py-2 pr-3">
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#2563EB]/12 text-[#2563EB]">
                            {actionLabel(a.action)}
                          </span>
                        </td>
                        <td className={`py-2 pr-3 whitespace-nowrap ${subtleText}`}>
                          {targetTypeLabel(a.targetType)}
                          {a.targetId ? ` #${a.targetId}` : ""}
                        </td>
                        <td
                          className={`py-2 max-w-xs truncate ${subtleText}`}
                          title={detailText}
                        >
                          {detailText || "-"}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </AsyncListState>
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
            : batchAction === "disable"
            ? "操作立即生效并写入审计日志；操作者本人、最后一位启用的平台管理员与租户所有者会被自动跳过并在结果中列出原因。"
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

      {/* 重置密码：支持自定义密码或自动生成一次性临时密码 */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => !resetBusy && setResetTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="重置用户密码"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold">重置用户密码</h3>
              <button
                type="button"
                onClick={() => !resetBusy && setResetTarget(null)}
                disabled={resetBusy}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 disabled:opacity-40"
                aria-label="关闭重置密码窗口"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className={`text-xs leading-relaxed ${subtleText}`}>
              {`将重置用户「${resetTarget.username}」的密码，该用户当前登录会话可能失效。此操作立即生效并写入审计日志。`}
            </p>
            <label className="block text-[11px] space-y-1">
              <span className={subtleText}>自定义密码（可选；留空则自动生成一次性临时密码）</span>
              <input
                type="text"
                autoFocus
                value={resetPasswordInput}
                onChange={(e) => {
                  setResetPasswordInput(e.target.value);
                  if (resetError) setResetError("");
                }}
                disabled={resetBusy}
                maxLength={128}
                placeholder={language === "en" ? "6–128 characters, letters and numbers" : "6~128 位，需同时包含字母和数字"}
                aria-invalid={!!resetError}
                className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none disabled:opacity-50 ${
                  resetError
                    ? "border-[#DC2626] focus:border-[#DC2626]"
                    : "border-slate-300 dark:border-slate-700 focus:border-[#2563EB]"
                }`}
              />
              {resetError ? (
                <span role="alert" className="block text-[11px] text-[#DC2626]">
                  {resetError}
                </span>
              ) : (
                <span className={`block text-[10px] ${subtleText}`}>
                  {language === "en"
                    ? "Leave blank to generate a temporary password. Custom password rule: 6–128 characters, containing both letters and numbers."
                    : `留空时将生成临时密码并在下一步展示；自定义密码规则：${PASSWORD_RULE_MESSAGE}。`}
                </span>
              )}
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setResetTarget(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                取消
              </button>
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => void handleConfirmReset()}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {resetBusy ? "重置中..." : "确认重置"}
              </button>
            </div>
          </div>
        </div>
      )}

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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setResetResult(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="密码重置结果"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}
          >
            <h3 className="text-sm font-semibold">密码已重置</h3>
            {resetResult.tempPassword ? (
              <>
                <p className={`text-xs ${subtleText}`}>
                  {`用户「${resetResult.username}」的临时密码如下，建议要求该用户登录后立即修改密码：`}
                </p>
                <code className="block p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 font-mono text-sm break-all select-all">
                  {resetResult.tempPassword}
                </code>
                <p className={`text-[11px] ${subtleText}`}>
                  有效期建议 24 小时内完成登录并修改；关闭本窗口后不再显示明文。
                </p>
              </>
            ) : (
              <p className={`text-xs ${subtleText}`}>
                {`用户「${resetResult.username}」的密码已更新为自定义密码，请通知该用户使用新密码登录。`}
              </p>
            )}
            <div className="flex justify-end gap-2">
              {resetResult.tempPassword && (
                <button
                  type="button"
                  onClick={handleCopyTempPassword}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 inline-flex items-center gap-1.5"
                >
                  {copiedTemp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedTemp ? "已复制" : "复制密码"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setResetResult(null)}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white"
              >
                {resetResult.tempPassword ? "我已保存" : "关闭"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 二次确认：清理孤儿数据 */}
      <ConfirmDialog
        open={cleanupOrphansOpen}
        title="清理孤儿数据"
        description="此操作不可撤销。系统将仅处理父记录已不存在的孤儿数据：解绑会话与 Trace 上失效的 kb_id / conversation_id（保留会话与 Trace 本体，置空悬空引用），删除孤儿评估记录、孤儿回归批次及其子项、无批次归属的孤儿子项与残留上传会话记录（含临时分片文件），并写入审计日志。"
        confirmLabel="确认执行清理"
        danger
        busy={cleanupOrphansBusy}
        onConfirm={handleCleanupOrphans}
        onCancel={() => !cleanupOrphansBusy && setCleanupOrphansOpen(false)}
      />

      {/* 会话治理：查看元数据与删除（不读取消息正文） */}
      {govTarget && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/50"
          onClick={() => !govLoading && setGovTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`会话治理 ${govTarget.username}`}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl max-h-[85dvh] flex flex-col rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">会话治理 · {govTarget.username}（ID {govTarget.id}）</h3>
              <button
                type="button"
                onClick={() => setGovTarget(null)}
                disabled={govLoading}
                className="p-1.5 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭会话治理窗口"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              仅展示会话标题、绑定知识库 ID、消息条数与创建时间等元数据，不读取消息正文；仅覆盖您所属租户下的会话。删除操作会记录操作审计日志。
            </p>
            <div className="overflow-y-auto min-h-0 flex-1">
              <AsyncListState
                loading={govLoading}
                error={govError}
                hasData={govList.length > 0}
                isEmpty={govList.length === 0}
                onRetry={() => void loadGovernanceList(govTarget)}
                compact
                emptyNode={<p className={`text-xs py-6 text-center ${subtleText}`}>该用户在当前租户下暂无会话</p>}
              >
                <div className="space-y-2">
                  {govList.map((c) => (
                    <div key={c.id} className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border ${darkMode ? "border-slate-800" : "border-slate-200"}`}>
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{c.title || `会话 #${c.id}`}</div>
                        <div className={`text-[11px] ${subtleText}`}>
                          会话 ID #{c.id} · 消息 {c.messageCount ?? 0} 条{c.kbId != null ? ` · 知识库 #${c.kbId}` : " · 未绑定知识库"}{c.createdAt ? ` · ${formatTime(c.createdAt)}` : ""}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setGovDeleteTarget(c); setGovDeleteTraces(false); }}
                        className="px-2.5 py-1 rounded-lg border border-[#DC2626]/40 text-[#DC2626] text-[11px] hover:bg-[#DC2626]/10 shrink-0"
                      >
                        删除会话
                      </button>
                    </div>
                  ))}
                </div>
              </AsyncListState>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setGovTarget(null)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700">关闭</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={govDeleteTarget != null}
        title="删除用户会话（治理操作）"
        description={`确定删除会话「${govDeleteTarget?.title || ""}」（#${govDeleteTarget?.id}）吗？该会话及其全部消息记录将被永久删除，操作会记录审计日志。`}
        confirmLabel="确认删除会话"
        danger
        busy={govDeleteBusy}
        onConfirm={handleDeleteGovernanceConversation}
        onCancel={() => !govDeleteBusy && setGovDeleteTarget(null)}
      >
        <label className={`mt-2 flex items-center gap-2 text-xs cursor-pointer ${subtleText}`}>
          <input
            type="checkbox"
            checked={govDeleteTraces}
            onChange={(e) => setGovDeleteTraces(e.target.checked)}
            disabled={govDeleteBusy}
            className="accent-[#DC2626]"
          />
          同时删除该会话关联的链路记录（Trace）（不勾选则保留 Trace）
        </label>
      </ConfirmDialog>

      {/* MF-8：新建用户弹窗 */}
      {createUserOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => !cuBusy && setCreateUserOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={language === "en" ? "Create user" : "新建用户"}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-[#2563EB]" />
                {language === "en" ? "Create user" : "新建用户"}
              </h3>
              <button
                type="button"
                onClick={() => !cuBusy && setCreateUserOpen(false)}
                disabled={cuBusy}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 disabled:opacity-40"
                aria-label={language === "en" ? "Close" : "关闭"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block text-xs space-y-1">
              <span className={subtleText}>{language === "en" ? "Username (required)" : "用户名（必填）"}</span>
              <input
                value={cuUsername}
                maxLength={32}
                autoFocus
                onChange={(e) => { setCuUsername(e.target.value); if (cuError) setCuError(""); }}
                placeholder={language === "en" ? "2–32 characters" : "2–32 位中英文、数字、下划线等"}
                className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
            </label>

            <div className="text-xs space-y-1">
              <label className="block space-y-1">
                <span className={subtleText}>{language === "en" ? "Initial password (required)" : "初始密码（必填）"}</span>
                <input
                  type="password"
                  value={cuPassword}
                  maxLength={128}
                  autoComplete="new-password"
                  onChange={(e) => { setCuPassword(e.target.value); if (cuError) setCuError(""); }}
                  placeholder={language === "en" ? "6–128 chars, letters and numbers" : "6~128 位，含字母和数字"}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
              </label>
              {(() => {
                const meta = passwordStrengthMeta(cuPassword, language === "en");
                return (
                  <div className="pt-1 space-y-1">
                    <div className="h-1 rounded-full bg-slate-500/15 overflow-hidden">
                      <div className={`h-full transition-all ${meta.barClass}`} style={{ width: `${meta.score}%` }} />
                    </div>
                    <p className={`text-[10px] ${subtleText}`}>
                      {language === "en" ? `Strength: ${meta.label}` : `密码强度：${meta.label}`}
                      {" · "}
                      {language === "en"
                        ? "Requires 6–128 characters with letters and numbers; longer passwords with mixed case and symbols are stronger."
                        : "底线为 6~128 位且含字母数字；更长并混合大小写与符号更安全。"}
                    </p>
                  </div>
                );
              })()}
            </div>

            <label className="block text-xs space-y-1">
              <span className={subtleText}>{language === "en" ? "Email (optional)" : "邮箱（可选）"}</span>
              <input
                type="email"
                value={cuEmail}
                maxLength={128}
                onChange={(e) => setCuEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
            </label>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block space-y-1">
                <span className={subtleText}>{language === "en" ? "Role" : "角色"}</span>
                <select
                  value={cuRole}
                  onChange={(e) => setCuRole(e.target.value as "user" | "admin")}
                  className="w-full px-2.5 py-2 rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="user" className="bg-slate-900 text-slate-100">{roleLabel("user")}</option>
                  <option value="admin" className="bg-slate-900 text-slate-100">{roleLabel("admin")}</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className={subtleText}>{language === "en" ? "Tenant (optional)" : "所属租户（可选）"}</span>
                <input
                  list="admin-tenant-options"
                  value={cuTenantId}
                  onChange={(e) => setCuTenantId(e.target.value)}
                  placeholder={language === "en" ? "Default tenant" : "默认（当前租户）"}
                  className="w-full px-2.5 py-2 rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
                <datalist id="admin-tenant-options">
                  {tenants.map((t) => (
                    <option key={t.tenantId} value={t.tenantId}>
                      {`${language === "en" ? "Tenant" : "租户"} #${t.tenantId}${t.ownerName ? ` · ${t.ownerName}` : ""}`}
                    </option>
                  ))}
                </datalist>
              </label>
            </div>

            {cuError && <p role="alert" className="text-xs text-[#DC2626]">{cuError}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={cuBusy}
                onClick={() => setCreateUserOpen(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {language === "en" ? "Cancel" : "取消"}
              </button>
              <button
                type="button"
                disabled={cuBusy}
                onClick={() => void handleCreateUser()}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {cuBusy ? (language === "en" ? "Creating..." : "创建中...") : (language === "en" ? "Create" : "创建")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MF-8：批量导入弹窗 */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => !importBusy && setImportOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={language === "en" ? "Bulk import users" : "批量导入用户"}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-[#2563EB]" />
                {language === "en" ? "Bulk import users" : "批量导入用户"}
              </h3>
              <button
                type="button"
                onClick={() => !importBusy && setImportOpen(false)}
                disabled={importBusy}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 disabled:opacity-40"
                aria-label={language === "en" ? "Close" : "关闭"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              {language === "en"
                ? "Paste a JSON array (or {\"users\": [...]}) or CSV lines in format username,password,email,role (role defaults to user). Header row is optional."
                : "支持粘贴 JSON 数组（或 {users:[...]}）或 CSV 文本，列格式为 username,password,email,role（role 可省略，默认 user；首行表头可省略）。"}
            </p>

            <textarea
              rows={6}
              value={importText}
              disabled={importBusy}
              onChange={(e) => { setImportText(e.target.value); setImportResult(null); }}
              placeholder={language === "en"
                ? 'username,password,email,role\nalice,Pwd123456,alice@example.com,user\nbob,Pwd654321,,user'
                : 'username,password,email,role\nalice,Pwd123456,alice@example.com,user\nbob,Pwd654321,,user'}
              className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
            />

            {(() => {
              const parsed = parseBatchImportText(importText);
              return (
                <div className={`rounded-xl border p-3 space-y-2 text-xs ${darkMode ? "border-slate-800 bg-[#0F172A]/50" : "border-slate-200 bg-[#F8FAFC]"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {language === "en"
                        ? `Preview: ${parsed.users.length} valid row(s)`
                        : `预览：可导入 ${parsed.users.length} 条`}
                      {parsed.errors.length > 0 && (
                        <span className="text-[#DC2626] ml-2">
                          {language === "en" ? `${parsed.errors.length} error(s)` : `${parsed.errors.length} 条错误`}
                        </span>
                      )}
                    </span>
                  </div>
                  {parsed.errors.length > 0 && (
                    <ul className="list-disc pl-4 text-[11px] text-[#DC2626] space-y-0.5">
                      {parsed.errors.slice(0, 8).map((err, i) => <li key={i}>{err}</li>)}
                    </ul>
                  )}
                  {parsed.users.length > 0 && (
                    <div className="max-h-32 overflow-y-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className={subtleText}>
                          <tr><th className="py-1 pr-2">Username</th><th className="py-1 pr-2">Email</th><th className="py-1">Role</th></tr>
                        </thead>
                        <tbody className="divide-y divide-inherit">
                          {parsed.users.map((u, idx) => (
                            <tr key={`${u.username}-${idx}`}>
                              <td className="py-1 pr-2 font-medium">{u.username}</td>
                              <td className={`py-1 pr-2 ${subtleText}`}>{u.email || "-"}</td>
                              <td className="py-1">{roleLabel(u.role)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}

            {importResult && (
              <div className={`rounded-xl border p-3 space-y-2 text-xs ${importResult.failed.length > 0 ? "border-[#D97706]/40 bg-[#D97706]/10" : "border-[#059669]/40 bg-[#059669]/10"}`}>
                <div className="font-semibold">
                  {language === "en"
                    ? `Import result: created ${importResult.created}, failed ${importResult.failed.length}`
                    : `导入结果：成功创建 ${importResult.created} 个，失败 ${importResult.failed.length} 个`}
                </div>
                {importResult.failed.length > 0 && (
                  <ul className="max-h-32 overflow-y-auto list-disc pl-4 text-[11px] space-y-0.5">
                    {importResult.failed.map((f, idx) => (
                      <li key={`${f.username}-${idx}`}>
                        <span className="font-medium">{f.username || "(未命名)"}</span>：{f.reason || (language === "en" ? "Unknown error" : "未知原因")}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={importBusy}
                onClick={() => setImportOpen(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {language === "en" ? "Close" : "关闭"}
              </button>
              <button
                type="button"
                disabled={importBusy || parseBatchImportText(importText).users.length === 0}
                onClick={() => void handleBatchImport()}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {importBusy ? (language === "en" ? "Importing..." : "导入中...") : (language === "en" ? "Import" : "开始导入")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MF-8：用户详情抽屉 */}
      {detailTarget && (() => {
        const en = language === "en";
        const langCode: "zh" | "en" = en ? "en" : "zh";
        const raw = detailData || {};
        const nestedUser = raw.user && typeof raw.user === "object" ? (raw.user as Record<string, unknown>) : null;
        const merged: Record<string, unknown> = { ...raw, ...(nestedUser || {}) };
        const infoRows: Array<{ label: string; value: string }> = [
          { label: "ID", value: String(merged.id ?? detailTarget.id) },
          { label: en ? "Username" : "用户名", value: String(merged.username ?? detailTarget.username) },
          { label: en ? "Email" : "邮箱", value: String(merged.email || detailTarget.email || "-") },
          { label: en ? "Global role" : "全局角色", value: roleLabel(String(merged.role ?? detailTarget.role)) },
          { label: en ? "Tenant role" : "租户角色", value: merged.tenantRole ? roleLabel(String(merged.tenantRole)) : (detailTarget.tenantRole || "-") },
          {
            label: en ? "Status" : "状态",
            value: (merged.disabled ?? detailTarget.disabled) ? (en ? "Disabled" : "已禁用") : (en ? "Active" : "正常"),
          },
          { label: en ? "Tenant ID" : "租户 ID", value: String(merged.tenantId ?? detailTarget.tenantId ?? "-") },
          { label: en ? "Created at" : "创建时间", value: formatTime((merged.createdAt as string) || detailTarget.createdAt) },
          { label: en ? "Last login" : "最近登录", value: formatTime(((merged.lastLoginAt as string | null | undefined) ?? detailTarget.lastLoginAt)) },
        ];
        const statsObj = raw.stats && typeof raw.stats === "object"
          ? (raw.stats as Record<string, unknown>)
          : merged.stats && typeof merged.stats === "object"
          ? (merged.stats as Record<string, unknown>)
          : null;
        const statEntries = statsObj ? Object.entries(statsObj).filter(([, v]) => v !== null && v !== undefined && typeof v !== "object") : [];
        const activityKeys = ["recentActivity", "recentActivities", "activities", "recentAudits", "auditLogs", "logs"];
        let activities: unknown[] | null = null;
        for (const k of activityKeys) {
          const val = raw[k] ?? merged[k];
          if (Array.isArray(val)) { activities = val; break; }
        }

        return (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-black/50"
            onClick={() => !detailLoading && setDetailTarget(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${en ? "User details" : "用户详情"} ${detailTarget.username}`}
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-lg h-full overflow-y-auto p-5 space-y-4 shadow-2xl ${cardBg} border-l border-inherit`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  {en ? `User details · ${detailTarget.username}` : `用户详情 · ${detailTarget.username}`}
                </h3>
                <button
                  type="button"
                  onClick={() => setDetailTarget(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-500/10"
                  aria-label={en ? "Close" : "关闭"}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {detailLoading && (
                <p className={`text-xs flex items-center gap-2 ${subtleText}`} role="status">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  {en ? "Loading user details…" : "正在加载用户详情…"}
                </p>
              )}

              {detailError && (
                <div role="alert" className="p-3 rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-xs text-[#D97706] flex flex-wrap items-center justify-between gap-2">
                  <span>{en ? `Could not load full detail (${detailError}); showing list info.` : `完整详情接口暂不可用（${detailError}），以下展示已有信息。`}</span>
                  <button type="button" onClick={() => void loadUserDetail(detailTarget)} className="px-2 py-0.5 rounded border border-[#D97706]/40">
                    {en ? "Retry" : "重试"}
                  </button>
                </div>
              )}

              <section className={`rounded-xl border p-3 space-y-2 ${darkMode ? "border-slate-800" : "border-slate-200"}`}>
                <h4 className="text-xs font-semibold">{en ? "Basic information" : "基本信息"}</h4>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  {infoRows.map((row) => (
                    <div key={row.label} className="min-w-0">
                      <dt className={`text-[10px] ${subtleText}`}>{row.label}</dt>
                      <dd className="mt-0.5 break-words tabular-nums">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className={`rounded-xl border p-3 space-y-2 ${darkMode ? "border-slate-800" : "border-slate-200"}`}>
                <h4 className="text-xs font-semibold">{en ? "Stats" : "统计信息"}</h4>
                {statEntries.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {statEntries.map(([k, v]) => (
                      <div key={k} className={`p-2 rounded-lg ${darkMode ? "bg-[#0F172A]/60" : "bg-[#F8FAFC]"}`}>
                        <div className={`text-[10px] ${subtleText}`}>{k}</div>
                        <div className="font-semibold tabular-nums mt-0.5">{String(v)}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={`text-[11px] ${subtleText}`}>
                    {detailLoading ? (en ? "Loading…" : "加载中…") : (en ? "No stats fields returned by the server." : "服务端未返回额外统计字段。")}
                  </p>
                )}
              </section>

              <section className={`rounded-xl border p-3 space-y-2 ${darkMode ? "border-slate-800" : "border-slate-200"}`}>
                <h4 className="text-xs font-semibold">{en ? "Recent activity" : "最近活动"}</h4>
                {activities && activities.length > 0 ? (
                  <ul className="space-y-2 text-xs">
                    {activities.slice(0, 20).map((item, idx) => {
                      if (item && typeof item === "object") {
                        const rec = item as Record<string, unknown>;
                        const act = rec.action != null ? String(rec.action) : null;
                        return (
                          <li key={idx} className={`p-2 rounded-lg ${darkMode ? "bg-[#0F172A]/60" : "bg-[#F8FAFC]"}`}>
                            <div className="font-medium">{act ? getAuditActionLabel(act, langCode) : (en ? "Activity" : "活动记录")}</div>
                            {rec.detail ? <div className={`text-[11px] mt-0.5 break-words ${subtleText}`}>{String(rec.detail)}</div> : null}
                            {rec.createdAt || rec.time ? <div className={`text-[10px] mt-0.5 tabular-nums ${subtleText}`}>{formatTime(String(rec.createdAt || rec.time))}</div> : null}
                          </li>
                        );
                      }
                      return <li key={idx} className="text-[11px] break-all">{String(item)}</li>;
                    })}
                  </ul>
                ) : (
                  <p className={`text-[11px] ${subtleText}`}>
                    {detailLoading ? (en ? "Loading…" : "加载中…") : (en ? "No recent activity returned." : "暂无最近活动数据。")}
                  </p>
                )}
              </section>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
