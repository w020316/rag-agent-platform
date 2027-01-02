"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, KeyRound, Menu, Pencil, Plus, ShieldAlert, Trash2, UserRound, X } from "lucide-react";
import { api, AuditLogItem, SessionInfo, UserProfile } from "../../../lib/api";
import { formatDateTime } from "../../../lib/time";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AsyncListState } from "../../../components/AsyncListState";
import { csvLine } from "../../../lib/csv";
import { passwordStrengthError, PASSWORD_RULE_MESSAGE } from "../../../lib/validation";
import { translateAuditDetail } from "../../../lib/auditI18n";
import { getAuditActionLabel } from "../../../lib/auditLabels";
import {
  changePasswordWithSessions,
  updateApiKey,
  type ApiKeyWithMetrics,
} from "../../../lib/adminKeysApi";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

type Tab = "profile" | "keys";

const AVATARS = ["robot", "cat", "fox", "panda", "owl", "rocket", "leaf", "star"];
const AVATAR_EMOJI: Record<string, string> = {
  robot: "🤖",
  cat: "🐱",
  fox: "🦊",
  panda: "🐼",
  owl: "🦉",
  rocket: "🚀",
  leaf: "🌿",
  star: "⭐",
};

const API_KEY_SCOPES = ["kb:read", "kb:search", "chat:stream"] as const;
const SCOPE_LABEL_KEY: Record<string, string> = {
  "kb:read": "知识库只读（查看库/文档/分块）",
  "kb:search": "知识库检索（search-debug）",
  "chat:stream": "流式问答（chat/stream）",
};
const SCOPE_SHORT: Record<string, { zh: string; en: string }> = {
  "kb:read": { zh: "知识库只读", en: "Read KB" },
  "kb:search": { zh: "知识库检索", en: "Search KB" },
  "chat:stream": { zh: "流式问答", en: "Chat Stream" },
};

/** 筛选下拉候选动作代码；展示文案统一走 getAuditActionLabel */
const AUDIT_FILTER_ACTIONS = [
  "LOGIN_SUCCESS", "LOGIN_FAILED", "LOGOUT", "ACCOUNT_REGISTER", "PASSWORD_CHANGE", "PASSWORD_RESET",
  // P1-03：历史别名 APIKEY_* 与 API_KEY_* 标签相同，下拉只保留正式键避免重复
  "API_KEY_CREATE", "API_KEY_REVOKE", "API_KEY_DELETE",
  "USER_RESET_PASSWORD", "USER_DISABLE", "USER_ENABLE", "USER_DELETE", "USER_ROLE_CHANGE", "USER_BATCH",
  "TENANT_DELETE", "TENANT_INVITE_CREATE", "TENANT_INVITE_REVOKE", "TENANT_MEMBER_ROLE", "TENANT_MEMBER_REMOVE",
  "TENANT_MEMBER_RESET_PASSWORD", "TENANT_OWNERSHIP_TRANSFER", "TENANT_LEAVE",
  "KB_CREATE", "KB_UPDATE", "KB_DELETE", "DOC_UPLOAD", "DOC_DELETE", "DOC_BATCH_DELETE",
  "MCP_CREATE", "MCP_UPDATE", "MCP_DELETE", "MCP_TOOL_TEST", "SYSTEM_CONFIG", "ACCOUNT_DELETE",
  "EVAL_CREATE", "EVAL_UPDATE", "EVAL_DELETE",
];

function normalizeScopes(scopes?: string[] | string | null): string[] {
  if (Array.isArray(scopes)) return scopes.filter(Boolean);
  if (typeof scopes === "string" && scopes.trim()) {
    return scopes.split(",").map((x) => x.trim()).filter(Boolean);
  }
  return [...API_KEY_SCOPES];
}

/** datetime-local 值 ↔ UTC 无时区 ISO 字符串（与后端 LocalDateTime 对齐） */
function toDatetimeLocalValue(value?: string | null): string {
  if (!value) return "";
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(value);
  const d = new Date(hasZone ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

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

export default function SettingsPage() {
  const router = useRouter();
  const { darkMode, username, setUsername, setProfileDisplay, language, setLanguage, setSidebarOpen, showToast, logout, tenantRole: storeTenantRole } =
    useWorkspaceStore();

  const [tab, setTab] = useState<Tab>("profile");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [email, setEmail] = useState("");
  const [nickname, setNickname] = useState("");
  const [avatar, setAvatar] = useState("robot");
  const [emailError, setEmailError] = useState("");
  const [nicknameError, setNicknameError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionFilter, setSessionFilter] = useState<"all" | "browser" | "cli">("all");
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionRevokeTarget, setSessionRevokeTarget] = useState<SessionInfo | null>(null);
  const [sessionRevokeBusy, setSessionRevokeBusy] = useState(false);
  const [revokeOthersOpen, setRevokeOthersOpen] = useState(false);
  const [revokeOthersBusy, setRevokeOthersBusy] = useState(false);
  const [staleCleanupOpen, setStaleCleanupOpen] = useState(false);
  const [staleCleanupBusy, setStaleCleanupBusy] = useState(false);
  const SESSION_PAGE_SIZE = 5;
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditAction, setAuditAction] = useState("");
  const [auditFrom, setAuditFrom] = useState("");
  const [auditTo, setAuditTo] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditExporting, setAuditExporting] = useState(false);
  const AUDIT_PAGE_SIZE = 10;

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdErrors, setPwdErrors] = useState<{ old?: string; next?: string; confirm?: string }>({});
  const [changingPassword, setChangingPassword] = useState(false);

  const [keys, setKeys] = useState<ApiKeyWithMetrics[]>([]);
  const [keysLoading, setKeysLoading] = useState(true);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [keyScopes, setKeyScopes] = useState<string[]>([...API_KEY_SCOPES]);
  const [keyExpiryDays, setKeyExpiryDays] = useState<string>("90");
  const [newKeyName, setNewKeyName] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [keyNameError, setKeyNameError] = useState("");
  const [plainKey, setPlainKey] = useState<string | null>(null);
  const [plainKeyId, setPlainKeyId] = useState<number | null>(null);
  const [copiedPlain, setCopiedPlain] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyWithMetrics | null>(null);
  /** 永久删除已吊销 Key */
  const [purgeTarget, setPurgeTarget] = useState<ApiKeyWithMetrics | null>(null);
  const [keySearch, setKeySearch] = useState("");
  const [keyPage, setKeyPage] = useState(1);
  const [keyPageSize, setKeyPageSize] = useState<10 | 20>(10);
  const [editKeyTarget, setEditKeyTarget] = useState<ApiKeyWithMetrics | null>(null);
  const [editKeyName, setEditKeyName] = useState("");
  const [editKeyScopes, setEditKeyScopes] = useState<string[]>([...API_KEY_SCOPES]);
  const [editExpiryMode, setEditExpiryMode] = useState<"never" | "days" | "date">("never");
  const [editExpiryDays, setEditExpiryDays] = useState<string>("30");
  const [editExpiryDate, setEditExpiryDate] = useState("");
  const [editMonthlyQuota, setEditMonthlyQuota] = useState("");
  const [editKeyError, setEditKeyError] = useState("");
  const [savingKeyEdit, setSavingKeyEdit] = useState(false);

  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    api
      .me()
      .then((p) => {
        setProfile(p);
        setEmail(p.email || "");
        setNickname(p.nickname || p.username || "");
        setAvatar(p.avatar || "robot");
        setProfileDisplay({ nickname: p.nickname || null, avatar: p.avatar || "robot" });
      })
      .catch(() => {});
    loadKeys();
    loadSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadMyAuditLogs(auditPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auditPage]);

  async function loadSessions() {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const list = await api.sessions();
      setSessions(Array.isArray(list) ? list : []);
    } catch (err) {
      // 保留旧数据，失败原因交给 AsyncListState 展示（不再清空为「暂无登录设备记录」）
      setSessionsError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setSessionsLoading(false);
    }
  }

  async function loadMyAuditLogs(page = auditPage) {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await api.myAuditLogs({
        page,
        size: AUDIT_PAGE_SIZE,
        action: auditAction || undefined,
        from: auditFrom || undefined,
        to: auditTo || undefined,
      });
      setAuditLogs(Array.isArray(res?.items) ? res.items : []);
      setAuditTotal(Number(res?.total ?? 0));
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setAuditLoading(false);
    }
  }

  async function handleExportAuditCsv() {
    if (auditExporting) return;
    setAuditExporting(true);
    try {
      const all: AuditLogItem[] = [];
      let page = 1;
      while (all.length < auditTotal || page === 1) {
        const res = await api.myAuditLogs({
          page,
          size: 500,
          action: auditAction || undefined,
          from: auditFrom || undefined,
          to: auditTo || undefined,
        });
        const items = Array.isArray(res?.items) ? res.items : [];
        all.push(...items);
        if (items.length < 500 || all.length >= Number(res?.total ?? 0)) break;
        page++;
        if (page > 40) break;
      }
      const en = language === "en";
      const header = en ? ["Action", "Detail", "Time"] : ["动作", "详情", "时间"];
      const lines = [csvLine(header), ...all.map((l) => csvLine([auditActionLabel(l.action), translateAuditDetail(l.detail, language), formatDateTime(l.createdAt)]))];
      const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `my-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(en ? `Exported ${all.length} audit records` : `已导出 ${all.length} 条操作日志`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "导出失败");
    } finally {
      setAuditExporting(false);
    }
  }

  async function handleRevokeSession() {
    if (!sessionRevokeTarget || sessionRevokeBusy) return;
    setSessionRevokeBusy(true);
    try {
      await api.revokeSession(sessionRevokeTarget.id);
      await loadSessions();
      setSessionRevokeTarget(null);
      showToast("该设备会话已注销", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "注销会话失败");
    } finally {
      setSessionRevokeBusy(false);
    }
  }

  async function handleRevokeOtherSessions() {
    if (revokeOthersBusy) return;
    setRevokeOthersBusy(true);
    try {
      const res = await api.revokeOtherSessions();
      await loadSessions();
      setRevokeOthersOpen(false);
      showToast(`已注销其他 ${res?.revoked ?? 0} 个设备会话`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "注销其他设备失败");
    } finally {
      setRevokeOthersBusy(false);
    }
  }

  async function handleCleanupStaleSessions() {
    if (staleCleanupBusy) return;
    setStaleCleanupBusy(true);
    try {
      const res = await api.revokeStaleSessions(30);
      await loadSessions();
      setStaleCleanupOpen(false);
      showToast(`已清理 ${res?.revoked ?? 0} 条超过 30 天未活跃的命令行/API 会话`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "清理历史设备会话失败");
    } finally {
      setStaleCleanupBusy(false);
    }
  }

  async function loadKeys() {
    setKeysLoading(true);
    setKeysError(null);
    try {
      const list = await api.listApiKeys();
      setKeys(Array.isArray(list) ? list : []);
    } catch (err) {
      setKeysError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setKeysLoading(false);
    }
  }

  async function handleSaveProfile() {
    const trimmed = email.trim();
    if (trimmed.length > 128) {
      setEmailError("邮箱长度不能超过 128 个字符");
      return;
    }
    if (trimmed && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
      setEmailError("邮箱格式不正确");
      return;
    }
    const nick = nickname.trim();
    if (!nick) {
      setNicknameError("昵称不能为空");
      showToast("昵称不能为空", "error");
      return;
    }
    if (nick.length > 30) {
      setNicknameError("昵称最多 30 个字符");
      showToast("昵称最多 30 个字符");
      return;
    }
    setNicknameError("");
    setEmailError("");
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({
        email: trimmed,
        nickname: nick,
        avatar,
      });
      showToast("资料已更新", "success");
      const nextNickname = res?.nickname ?? nick;
      const nextAvatar = res?.avatar ?? avatar;
      setProfile((p) =>
        p
          ? {
              ...p,
              email: res?.email ?? p.email,
              nickname: res?.nickname ?? p.nickname,
              avatar: res?.avatar ?? p.avatar,
            }
          : p
      );
      setNickname(nextNickname);
      setAvatar(nextAvatar);
      setProfileDisplay({ nickname: nextNickname || null, avatar: nextAvatar || null });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新资料失败");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword() {
    const en = language === "en";
    // P1-4：逐项行内校验，明确告知具体问题而不是静默无响应
    const nextErrors: { old?: string; next?: string; confirm?: string } = {};
    if (!oldPassword) nextErrors.old = en ? "Enter your current password" : "请输入原密码";
    if (!newPassword) nextErrors.next = en ? "Enter a new password" : "请输入新密码";
    else if (oldPassword && newPassword === oldPassword) {
      nextErrors.next = en ? "New password must be different from the current password" : "新密码不能与旧密码相同";
    } else {
      const pwdErr = passwordStrengthError(newPassword);
      if (pwdErr) nextErrors.next = en ? "6–128 characters, containing both letters and numbers" : pwdErr;
    }
    if (!confirmPassword) nextErrors.confirm = en ? "Re-enter the new password" : "请再次输入新密码";
    else if (newPassword !== confirmPassword) nextErrors.confirm = en ? "Passwords do not match" : "两次输入的新密码不一致";
    setPwdErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setChangingPassword(true);
    try {
      const res = await changePasswordWithSessions(oldPassword, newPassword);
      const baseMsg = en
        ? "Other devices have been signed out; this device remains signed in."
        : "其他设备登录状态已失效，当前设备保持登录";
      const revoked = res?.revokedOtherSessions;
      const msg =
        typeof revoked === "number" && revoked >= 0
          ? en
            ? `${baseMsg} (${revoked} other session(s) revoked)`
            : `${baseMsg}（已注销 ${revoked} 个其他设备会话）`
          : baseMsg;
      showToast(msg, "success");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwdErrors({});
      await loadSessions();
    } catch (err) {
      const message = err instanceof Error ? err.message : (en ? "Failed to change password" : "修改密码失败");
      if (/原密码|当前密码|old password|current password/i.test(message)) {
        setPwdErrors({ old: message });
      } else {
        showToast(message, "error");
      }
    } finally {
      setChangingPassword(false);
    }
  }

  /** 一键复制明文 Key（P1-4：仅展示一次，避免手动选中失败导致密钥丢失） */
  async function handleCopyPlainKey() {
    if (!plainKey) return;
    try {
      await navigator.clipboard.writeText(plainKey);
      setCopiedPlain(true);
      setTimeout(() => setCopiedPlain(false), 1800);
      showToast("密钥已复制到剪贴板", "success");
    } catch {
      showToast("复制失败，请手动选中密钥文本复制");
    }
  }

  /** 下载密钥文本文件，便于接入方保存到本地密钥库 */
  function handleDownloadPlainKey() {
    if (!plainKey) return;
    const blob = new Blob([`NexusRAG API Key\n${plainKey}\n\n请求头示例：X-API-Key: ${plainKey}\n`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nexusrag-api-key.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  function isCliUserAgent(ua?: string | null): boolean {
    if (!ua) return false;
    const lower = ua.toLowerCase();
    return (
      lower.includes("powershell") ||
      lower.includes("curl") ||
      lower.includes("python") ||
      lower.includes("postman") ||
      lower.includes("httpie") ||
      lower.includes("wget") ||
      lower.includes("node") ||
      lower.includes("axios") ||
      lower.includes("okhttp") ||
      lower.includes("go-http") ||
      lower.includes("java")
    );
  }

  /** P2-21：把原始 User-Agent 归一为可读设备名 */
  function deviceLabel(ua?: string | null): string {
    const en = language === "en";
    if (!ua) return en ? "Unknown device" : "未知设备";
    const lower = ua.toLowerCase();
    if (lower.includes("powershell")) return en ? "CLI client (PowerShell)" : "命令行客户端（PowerShell）";
    if (lower.includes("curl")) return en ? "CLI client (curl)" : "命令行客户端（curl）";
    if (lower.includes("python")) return en ? "Python client" : "Python 客户端";
    if (lower.includes("postman")) return en ? "Postman" : "Postman 客户端";
    if (lower.includes("httpie")) return en ? "HTTPie CLI" : "HTTPie 命令行";
    if (lower.includes("edg/")) return en ? "Microsoft Edge" : "Microsoft Edge 浏览器";
    if (lower.includes("chrome/")) return en ? "Google Chrome" : "Chrome 浏览器";
    if (lower.includes("firefox/")) return en ? "Mozilla Firefox" : "Firefox 浏览器";
    if (lower.includes("safari/")) return en ? "Safari" : "Safari 浏览器";
    return ua.length > 48 ? `${ua.slice(0, 48)}…` : ua;
  }

  /** 后端时间戳为无时区的 UTC 字符串，展示时转为本地时间 */
  function formatKeyTime(value?: string | null): string {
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

  async function handleCreateKey() {
    if (isViewer) {
      showToast(language === "en" ? "Read-only (VIEWER) members cannot create API keys" : "只读成员不能创建 API Key", "error");
      return;
    }
    if (keyScopes.length === 0) {
      setKeyNameError("请至少勾选一个权限范围");
      return;
    }
    if (!newKeyName.trim()) {
      setKeyNameError("请填写密钥名称后再创建");
      showToast("请填写密钥名称", "error");
      return;
    }
    setKeyNameError("");
    setCreatingKey(true);
    try {
      const days = keyExpiryDays === "never" ? null : Number(keyExpiryDays);
      const res = await api.createApiKey(newKeyName.trim(), { scopes: keyScopes, expiresInDays: days });
      setPlainKey(res.apiKey);
      setPlainKeyId(res.id);
      setCopiedPlain(false);
      setNewKeyName("");
      await loadKeys();
    } catch (err) {
      // 直接展示服务端返回的 message（例如 VIEWER 专属 403 文案）
      showToast(err instanceof Error ? err.message : (language === "en" ? "Failed to create API key" : "创建 API Key 失败"), "error");
    } finally {
      setCreatingKey(false);
    }
  }

  function openEditKey(k: ApiKeyWithMetrics) {
    if (k.revoked) {
      showToast(
        language === "en" ? "Revoked keys cannot be edited; please create a new key" : "已吊销的 Key 不可编辑，请重新创建新 Key",
        "error"
      );
      return;
    }
    if (isViewer) return;
    const knownScopes = normalizeScopes(k.scopes).filter((s) => (API_KEY_SCOPES as readonly string[]).includes(s));
    setEditKeyTarget(k);
    setEditKeyName(k.name || "");
    setEditKeyScopes(knownScopes.length > 0 ? knownScopes : [...API_KEY_SCOPES]);
    setEditExpiryMode(k.expiresAt ? "date" : "never");
    const dtLocal = toDatetimeLocalValue(k.expiresAt);
    setEditExpiryDate(dtLocal || toDatetimeLocalValue(new Date(Date.now() + 30 * 86400000).toISOString()));
    setEditExpiryDays("30");
    setEditMonthlyQuota(k.monthlyQuota != null ? String(k.monthlyQuota) : "");
    setEditKeyError("");
  }

  async function handleSaveKeyEdit() {
    if (!editKeyTarget || savingKeyEdit) return;
    const en = language === "en";
    const name = editKeyName.trim();
    if (!name || name.length > 128) {
      setEditKeyError(en ? "Name must be 1–128 characters" : "名称长度需为 1~128 个字符");
      return;
    }
    if (/[<>]/.test(name)) {
      setEditKeyError(en ? "Name cannot contain < or >" : "名称不能包含 < 或 > 尖括号");
      return;
    }
    if (editKeyScopes.length === 0) {
      setEditKeyError(en ? "Select at least one permission scope" : "请至少保留一项权限范围");
      return;
    }

    let expiresAt: string | null = null;
    if (editExpiryMode === "days") {
      const days = Number(editExpiryDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        setEditKeyError(en ? "Days must be an integer between 1 and 3650" : "有效天数需为 1~3650 的整数");
        return;
      }
      expiresAt = new Date(Date.now() + days * 86400000).toISOString();
    } else if (editExpiryMode === "date") {
      if (!editExpiryDate) {
        setEditKeyError(en ? "Choose an expiry date and time" : "请选择到期时间");
        return;
      }
      const d = new Date(editExpiryDate);
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
        setEditKeyError(en ? "Expiry time must be later than now" : "到期时间必须晚于当前时间");
        return;
      }
      expiresAt = d.toISOString();
    }

    let monthlyQuota: number | null = null;
    if (editMonthlyQuota.trim() !== "") {
      const q = Number(editMonthlyQuota.trim());
      if (!Number.isInteger(q) || q < 1) {
        setEditKeyError(en ? "Monthly quota must be a positive integer, or leave blank for unlimited" : "月度配额需为正整数，留空表示不限");
        return;
      }
      monthlyQuota = q;
    }

    setSavingKeyEdit(true);
    setEditKeyError("");
    try {
      const savedId = editKeyTarget.id;
      const updated = await updateApiKey(savedId, { name, scopes: editKeyScopes, expiresAt, monthlyQuota });
      setKeys((prev) => prev.map((item) => (item.id === savedId ? { ...item, ...(updated || {}), id: savedId } : item)));
      setEditKeyTarget(null);
      showToast(en ? "API key updated" : "API Key 已更新", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : (en ? "Failed to update API key" : "更新 API Key 失败"), "error");
    } finally {
      setSavingKeyEdit(false);
    }
  }

  async function handleRevokeKey() {
    if (!revokeTarget) return;
    const id = revokeTarget.id;
    setRevokeTarget(null);
    try {
      await api.revokeApiKey(id);
      await loadKeys();
      // B22：吊销的正是当前展示明文的 Key 时立即收起明文区，不再等到刷新页面
      if (plainKeyId === id) {
        setPlainKey(null);
        setPlainKeyId(null);
      }
      showToast("API Key 已吊销", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "吊销失败");
    }
  }

  /** 永久删除已吊销的 Key */
  async function handlePurgeKey() {
    if (!purgeTarget) return;
    const id = purgeTarget.id;
    setPurgeTarget(null);
    try {
      await api.purgeApiKey(id);
      await loadKeys();
      if (plainKeyId === id) {
        setPlainKey(null);
        setPlainKeyId(null);
      }
      showToast("API Key 已删除", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除 API Key 失败");
    }
  }

  async function handleDeleteAccount() {
    const uname = profile?.username || username || "";
    if (!accountPassword || confirmText.trim() !== uname) {
      showToast("请输入当前密码和确认用户名", "error");
      return;
    }
    setDeletingAccount(true);
    try {
      await api.deleteAccount({ password: accountPassword, confirmUsername: uname });
      setDeleteAccountOpen(false);
      await logout();
      showToast("账号已注销，全部数据已删除", "success");
      router.replace("/login");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "注销账号失败");
    } finally {
      setDeletingAccount(false);
    }
  }

  function scopeShortLabel(scopes?: string[] | string | null): string {
    const list = normalizeScopes(scopes);
    const en = language === "en";
    const labels = list.map((s) => (SCOPE_SHORT[s] ? (en ? SCOPE_SHORT[s].en : SCOPE_SHORT[s].zh) : s));
    return labels.join(" / ");
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-600";
  const inputCls =
    "px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]";

  function roleLabel(role?: string | null): string {
    const en = language === "en";
    const map: Record<string, string> = en
      ? { user: "User", admin: "Admin", OWNER: "Owner", ADMIN: "Admin", MEMBER: "Member", VIEWER: "Viewer" }
      : { user: "普通用户", admin: "管理员", OWNER: "所有者", ADMIN: "管理员", MEMBER: "成员", VIEWER: "只读成员" };
    return (role && map[role]) || role || "-";
  }

  function auditActionLabel(action: string): string {
    return getAuditActionLabel(action, language === "en" ? "en" : "zh");
  }

  const isViewer = profile?.tenantRole ? profile.tenantRole === "VIEWER" : storeTenantRole === "VIEWER";
  const auditTotalPages = Math.max(1, Math.ceil(auditTotal / AUDIT_PAGE_SIZE));
  const keyKeyword = keySearch.trim().toLowerCase();
  const filteredKeys = keyKeyword
    ? keys.filter(
        (k) =>
          (k.name || "").toLowerCase().includes(keyKeyword) ||
          (k.keyPrefix || "").toLowerCase().includes(keyKeyword)
      )
    : keys;
  const keyTotalPages = Math.max(1, Math.ceil(filteredKeys.length / keyPageSize));
  const currentKeyPage = Math.min(keyPage, keyTotalPages);
  const pagedKeys = filteredKeys.slice(
    (currentKeyPage - 1) * keyPageSize,
    currentKeyPage * keyPageSize
  );
  const cliSessions = sessions.filter((s) => isCliUserAgent(s.userAgent));
  const filteredSessions =
    sessionFilter === "cli"
      ? cliSessions
      : sessionFilter === "browser"
      ? sessions.filter((s) => !isCliUserAgent(s.userAgent))
      : sessions;
  const totalSessionPages = Math.max(1, Math.ceil(filteredSessions.length / SESSION_PAGE_SIZE));
  const currentSessionPage = Math.min(sessionPage, totalSessionPages);
  const pagedSessions = filteredSessions.slice(
    (currentSessionPage - 1) * SESSION_PAGE_SIZE,
    currentSessionPage * SESSION_PAGE_SIZE
  );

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
            <h1 className="text-sm font-semibold">个人中心</h1>
            <p className={`text-[11px] ${subtleText}`}>账号资料、密码与开放 API Key 管理</p>
          </div>
        </div>
        <div className="grid grid-cols-2 p-1 rounded-xl border border-inherit">
          {(
            [
              { key: "profile", label: "账号资料", icon: UserRound },
              { key: "keys", label: "API Key", icon: KeyRound },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors ${
                tab === key ? "bg-[#2563EB] text-white" : subtleText
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-3xl w-full mx-auto space-y-6">
        {tab === "profile" && (
          <>
            <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
              <h2 className="text-sm font-semibold">账号资料</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>用户名（不可修改）</span>
                  <input value={profile?.username ?? username ?? ""} disabled className={`w-full ${inputCls} opacity-60`} />
                </label>
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>邮箱</span>
                  <input
                    id="profile-email"
                    name="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (emailError) setEmailError("");
                    }}
                    placeholder="用于接收通知（可选，最多 128 字符）"
                    maxLength={128}
                    className={`w-full ${inputCls} ${emailError ? "border-[#DC2626]" : ""}`}
                  />
                  {emailError && <p className="text-[11px] text-[#DC2626]">{emailError}</p>}
                </label>
                <label className="text-xs space-y-1 block">
                  <span className={subtleText}>昵称</span>
                  <input
                    id="profile-nickname"
                    name="nickname"
                    value={nickname}
                    maxLength={30}
                    onChange={(e) => {
                      setNickname(e.target.value);
                      if (nicknameError) setNicknameError("");
                    }}
                    placeholder="展示在侧边栏与团队成员列表"
                    aria-invalid={nicknameError ? true : undefined}
                    className={`w-full ${inputCls} ${nicknameError ? "border-[#DC2626]" : ""}`}
                  />
                  {nicknameError && (
                    <p role="alert" className="text-[11px] text-[#DC2626]">
                      {nicknameError}
                    </p>
                  )}
                  <p className={`text-[11px] text-right ${subtleText}`}>{nickname.length}/30</p>
                </label>
              </div>
              <div className="space-y-1.5">
                <span className={`text-xs ${subtleText}`}>头像</span>
                <div className="flex flex-wrap gap-1.5">
                  {AVATARS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setAvatar(a)}
                      className={`w-9 h-9 rounded-xl border text-lg flex items-center justify-center transition-colors ${
                        avatar === a
                          ? "border-[#2563EB] bg-[#2563EB]/10"
                          : "border-slate-300 dark:border-slate-700 hover:border-[#2563EB]/60"
                      }`}
                      aria-label={`选择头像 ${a}`}
                      title={a}
                    >
                      {AVATAR_EMOJI[a]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <span className={`text-xs ${subtleText}`}>界面语言 / Language</span>
                <div className="flex gap-1.5">
                  {(["zh", "en"] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setLanguage(lang)}
                      className={`px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        language === lang
                          ? "bg-[#2563EB] border-[#2563EB] text-white"
                          : "border-slate-300 dark:border-slate-700 hover:border-[#2563EB]"
                      }`}
                    >
                      {lang === "zh" ? "中文" : "English"}
                    </button>
                  ))}
                </div>
                <p className={`text-xs ${subtleText}`}>
                  切换后全站界面文案立即生效（含当前页面）；专业术语、用户输入与代码块保持原样。
                </p>
              </div>
              <div className="flex items-center justify-between">
                <span className={`text-[11px] ${subtleText}`}>
                  <span>{`租户 ID：${profile?.tenantId ?? "-"}`}</span>
                  <span>{` · 全局角色：${roleLabel(profile?.role)}`}</span>
                  {profile?.tenantRole ? <span>{` · 团队角色：${roleLabel(profile.tenantRole)}`}</span> : null}
                </span>
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  disabled={savingProfile}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
                >
                  {savingProfile ? "保存中..." : "保存资料"}
                </button>
              </div>
            </section>

            <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
              <h2 className="text-sm font-semibold">修改密码</h2>
              <div className="grid grid-cols-1 gap-3">
                <div className="space-y-1">
                  <input
                    id="pwd-old"
                    name="oldPassword"
                    type="password"
                    value={oldPassword}
                    onChange={(e) => {
                      setOldPassword(e.target.value);
                      if (pwdErrors.old) setPwdErrors((prev) => ({ ...prev, old: undefined }));
                    }}
                    placeholder="原密码"
                    autoComplete="current-password"
                    className={`w-full ${inputCls} ${pwdErrors.old ? "border-[#DC2626]" : ""}`}
                  />
                  {pwdErrors.old && <p className="text-[11px] text-[#DC2626]">{pwdErrors.old}</p>}
                </div>
                <div className="space-y-1">
                  <input
                    id="pwd-new"
                    name="newPassword"
                    type="password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (pwdErrors.next) setPwdErrors((prev) => ({ ...prev, next: undefined }));
                    }}
                    placeholder={language === "en" ? "6–128 characters, letters and numbers" : PASSWORD_RULE_MESSAGE} maxLength={128}
                    autoComplete="new-password"
                    className={`w-full ${inputCls} ${pwdErrors.next ? "border-[#DC2626]" : ""}`}
                  />
                  {pwdErrors.next && <p className="text-[11px] text-[#DC2626]">{pwdErrors.next}</p>}
                </div>
                <div className="space-y-1">
                  <input
                    id="pwd-confirm"
                    name="confirmPassword"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (pwdErrors.confirm) setPwdErrors((prev) => ({ ...prev, confirm: undefined }));
                    }}
                    placeholder="确认新密码"
                    autoComplete="new-password"
                    className={`w-full ${inputCls} ${pwdErrors.confirm ? "border-[#DC2626]" : ""}`}
                  />
                  {pwdErrors.confirm && <p className="text-[11px] text-[#DC2626]">{pwdErrors.confirm}</p>}
                </div>
                <p className={`text-xs ${subtleText}`}>
                  {language === "en"
                    ? "Password requirements: 6–128 characters, containing both letters and numbers. After a successful password change, this device stays signed in while sessions on other devices are revoked; the new password cannot be the same as the old password."
                    : "密码要求：6~128 个字符，且同时包含字母和数字。修改成功后当前设备保持登录，其他设备会话将被注销；新密码不能与旧密码相同。"}
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleChangePassword}
                  disabled={changingPassword}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
                >
                  {changingPassword ? "提交中..." : "修改密码"}
                </button>
              </div>
            </section>

            <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">登录设备</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {cliSessions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setStaleCleanupOpen(true)}
                      disabled={staleCleanupBusy}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB] hover:text-[#2563EB] transition-colors disabled:opacity-50"
                      title="批量清理 30 天前未活跃的命令行/API 客户端会话，保留当前设备"
                    >
                      清理历史命令行会话
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRevokeOthersOpen(true)}
                    disabled={revokeOthersBusy || sessions.filter((s) => !s.current).length === 0}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#DC2626] hover:text-[#DC2626] transition-colors disabled:opacity-50"
                  >
                    {revokeOthersBusy ? "处理中..." : "退出其他设备"}
                  </button>
                </div>
              </div>
              <p className={`text-[11px] ${subtleText}`}>
                {sessions.length > 0
                  ? `共 ${sessions.length} 个最近 30 天内创建的登录会话（每页显示 ${SESSION_PAGE_SIZE} 条，可分类筛选并翻页查看）；更早创建的会话不再显示。`
                  : "仅展示最近 30 天内创建的登录会话；已退出或过期的设备不会出现在列表中。"}
              </p>
              {sessions.length > 0 && (
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="设备类型筛选">
                  {(
                    [
                      { key: "all", label: "全部设备", count: sessions.length },
                      {
                        key: "browser",
                        label: "浏览器设备",
                        count: sessions.filter((s) => !isCliUserAgent(s.userAgent)).length,
                      },
                      { key: "cli", label: "命令行/API", count: cliSessions.length },
                    ] as const
                  ).map(({ key, label, count }) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={sessionFilter === key}
                      onClick={() => {
                        setSessionFilter(key);
                        setSessionPage(1);
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] transition-colors ${
                        sessionFilter === key
                          ? "border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB] font-medium"
                          : "border-slate-300 dark:border-slate-700 hover:border-[#2563EB]/60"
                      }`}
                    >
                      {language === "en" ? `${label === "全部设备" ? "All devices" : label === "浏览器设备" ? "Browser devices" : "CLI/API"} (${count})` : `${label}（${count}）`}
                    </button>
                  ))}
                </div>
              )}
              <AsyncListState
                loading={sessionsLoading}
                error={sessionsError}
                hasData={sessions.length > 0}
                isEmpty={filteredSessions.length === 0}
                onRetry={() => void loadSessions()}
                compact
                emptyNode={<p className={`text-xs py-2 text-center ${subtleText}`}>{sessions.length === 0 ? "暂无登录设备记录" : "该分类下暂无设备记录"}</p>}
              >
                <div className="space-y-2">
                  {pagedSessions.map((s) => (
                    <div
                      key={s.id}
                      className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                        darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium" title={s.userAgent || undefined}>
                          <span>{deviceLabel(s.userAgent)}</span>
                          {s.current && (
                            <>
                              {" "}
                              <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-[#059669]/15 text-[#059669]">
                                {language === "en" ? "This device" : "当前设备"}
                              </span>
                            </>
                          )}
                        </div>
                        <div className={`text-[11px] mt-0.5 tabular-nums ${subtleText}`}>
                          {language === "en"
                            ? `IP ${s.ip || "-"} · Last active ${formatDateTime(s.lastSeenAt)} · Signed in ${formatDateTime(s.createdAt)}`
                            : `IP ${s.ip || "-"} · 最近活跃 ${formatDateTime(s.lastSeenAt)} · 登录于 ${formatDateTime(s.createdAt)}`}
                        </div>
                      </div>
                      {!s.current && (
                        <button
                          type="button"
                          onClick={() => setSessionRevokeTarget(s)}
                          disabled={sessionRevokeBusy}
                          className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] hover:text-[#DC2626] shrink-0 disabled:opacity-50"
                        >
                          注销
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </AsyncListState>
              {totalSessionPages > 1 && sessions.length > 0 && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSessionPage((p) => Math.max(1, currentSessionPage - 1))}
                    disabled={currentSessionPage <= 1}
                    className="px-2.5 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <span className={`text-[11px] tabular-nums ${subtleText}`}>
                    {`第 ${currentSessionPage} / ${totalSessionPages} 页 · 共 ${filteredSessions.length} 条`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSessionPage((p) => Math.min(totalSessionPages, currentSessionPage + 1))}
                    disabled={currentSessionPage >= totalSessionPages}
                    className="px-2.5 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              )}
            </section>

            <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">我的操作日志</h2>
                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  disabled={auditExporting || (!!auditError && auditLogs.length === 0)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB] disabled:opacity-50"
                >
                  {auditExporting ? "正在导出…" : "导出筛选结果 CSV"}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <select
                  value={auditAction}
                  onChange={(e) => { setAuditAction(e.target.value); setAuditPage(1); }}
                  aria-label="全部动作"
                  className={`px-2 py-1 rounded-lg border bg-transparent ${darkMode ? "border-slate-700" : "border-slate-300"}`}
                >
                  <option value="">{language === "en" ? "All actions" : "全部动作"}</option>
                  {AUDIT_FILTER_ACTIONS.map((k) => (
                    <option key={k} value={k}>{auditActionLabel(k)}</option>
                  ))}
                </select>
                <input type="date" value={auditFrom} onChange={(e) => { setAuditFrom(e.target.value); setAuditPage(1); }} aria-label="开始日期" className={`px-2 py-1 rounded-lg border bg-transparent ${darkMode ? "border-slate-700" : "border-slate-300"}`} />
                <input type="date" value={auditTo} onChange={(e) => { setAuditTo(e.target.value); setAuditPage(1); }} aria-label="结束日期" className={`px-2 py-1 rounded-lg border bg-transparent ${darkMode ? "border-slate-700" : "border-slate-300"}`} />
                <button type="button" onClick={() => void loadMyAuditLogs(auditPage)} className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white">{language === "en" ? "Apply" : "查询"}</button>
                <button type="button" onClick={() => { setAuditAction(""); setAuditFrom(""); setAuditTo(""); setAuditPage(1); }} className={`px-2.5 py-1 rounded-lg border ${darkMode ? "border-slate-700" : "border-slate-300"}`}>{language === "en" ? "Reset" : "重置"}</button>
              </div>
              <AsyncListState
                loading={auditLoading}
                error={auditError}
                hasData={auditLogs.length > 0}
                isEmpty={auditLogs.length === 0}
                onRetry={() => void loadMyAuditLogs(auditPage)}
                compact
                emptyNode={<p className={`text-xs py-2 text-center ${subtleText}`}>暂无操作记录</p>}
              >
                <div className="space-y-1.5">
                  <div className={`grid grid-cols-[92px_1fr_auto] gap-2 text-[10px] uppercase tracking-wider ${subtleText}`}>
                    <span>动作</span>
                    <span>详情</span>
                    <span>时间</span>
                  </div>
                  {auditLogs.map((log) => (
                    <div key={log.id} className="grid grid-cols-[92px_1fr_auto] gap-2 text-[11px] items-start">
                      <span className="font-medium truncate" title={auditActionLabel(log.action)}>
                        {auditActionLabel(log.action)}
                      </span>
                      <span className={`min-w-0 break-words ${subtleText}`}>
                        {translateAuditDetail(normalizeAuditDetail(log.action, log.detail), language) || "-"}
                      </span>
                      <span className={`shrink-0 tabular-nums ${subtleText}`}>
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </AsyncListState>
              <div className="flex items-center justify-between pt-1 text-[11px]">
                <span className={subtleText}>{language === "en" ? `Page ${auditPage} / ${auditTotalPages} · ${auditTotal} records` : `第 ${auditPage} / ${auditTotalPages} 页 · 共 ${auditTotal} 条`}</span>
                <div className="flex gap-2">
                  <button type="button" disabled={auditPage <= 1 || auditLoading} onClick={() => setAuditPage((p) => Math.max(1, p - 1))} className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40">{language === "en" ? "Previous" : "上一页"}</button>
                  <button type="button" disabled={auditPage >= auditTotalPages || auditLoading} onClick={() => setAuditPage((p) => p + 1)} className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40">{language === "en" ? "Next" : "下一页"}</button>
                </div>
              </div>
            </section>

            <section className={`p-5 rounded-2xl border border-[#DC2626]/40 space-y-3 ${cardBg}`}>
              <h2 className="text-sm font-semibold text-[#DC2626] flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                危险操作
              </h2>
              <p className={`text-xs ${subtleText}`}>
                注销账号将永久删除你的全部数据：对话、知识库、文档、评估记录与 API Key，且不可恢复。
              </p>
              <button
                type="button"
                disabled={profile?.role === "admin"}
                title={profile?.role === "admin" ? "平台管理员账号不允许自助注销" : undefined}
                onClick={() => {
                  setConfirmText("");
                  setAccountPassword("");
                  setDeleteAccountOpen(true);
                }}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#DC2626] hover:bg-red-500 text-white disabled:opacity-40"
              >
                注销账号
              </button>
            </section>
          </>
        )}

        {tab === "keys" && (
          <>
            <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
              <h2 className="text-sm font-semibold">创建 API Key</h2>
              <p className={`text-xs ${subtleText}`}>
                开放 API Key 允许第三方以请求头 <code className="font-mono">X-API-Key</code> 调用开放接口（知识库读取、检索调试、流式问答）。
                明文密钥仅在创建时展示一次，请妥善保存。
              </p>
              <div className="space-y-2">
                <span className={`text-xs font-medium ${subtleText}`}>权限范围</span>
                <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
                  {API_KEY_SCOPES.map((sc) => (
                    <label key={sc} className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={keyScopes.includes(sc)}
                        disabled={isViewer}
                        onChange={(e) => {
                          setKeyScopes((prev) => e.target.checked ? [...prev, sc] : prev.filter((x) => x !== sc));
                          if (keyNameError) setKeyNameError("");
                        }}
                      />
                      <span>{SCOPE_LABEL_KEY[sc]}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={subtleText}>有效期</span>
                <select
                  value={keyExpiryDays}
                  disabled={isViewer}
                  onChange={(e) => setKeyExpiryDays(e.target.value)}
                  aria-label="有效期"
                  className={`px-2.5 py-1.5 rounded-lg border bg-transparent ${darkMode ? "border-slate-700" : "border-slate-300"}`}
                >
                  <option value="never">永不过期</option>
                  <option value="30">30 天</option>
                  <option value="90">90 天</option>
                  <option value="180">180 天</option>
                  <option value="365">365 天</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  id="apikey-name"
                  name="apiKeyName"
                  value={newKeyName}
                  disabled={isViewer}
                  maxLength={64}
                  onChange={(e) => {
                    setNewKeyName(e.target.value);
                    if (keyNameError) setKeyNameError("");
                  }}
                  placeholder="密钥名称（如 数据同步机器人）"
                  aria-invalid={keyNameError ? true : undefined}
                  className={`flex-1 ${inputCls}`}
                />
                <button
                  type="button"
                  onClick={handleCreateKey}
                  disabled={creatingKey || isViewer}
                  title={isViewer ? (language === "en" ? "Read-only members cannot create API keys" : "只读成员不能创建 API Key") : undefined}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {creatingKey ? (language === "en" ? "Creating..." : "创建中...") : (language === "en" ? "Create" : "创建")}
                </button>
              </div>
              <p className={`text-[11px] ${subtleText}`}>
                {isViewer
                  ? language === "en"
                    ? "Read-only (VIEWER) members cannot create API keys. You can still ask questions and manage your own conversations."
                    : "只读成员不能创建 API Key：可正常提问并管理本人会话，但不能修改知识库/文档、分享链接、团队成员、共享评估、工具配置或 API Key。"
                  : language === "en"
                  ? "Least-privilege protection: this key can only call the endpoints selected above and cannot issue new keys, read member emails, modify accounts or deactivate accounts. The plaintext secret is shown once only."
                  : "最小权限保护：该 Key 仅能调用上方勾选的开放接口，不能签发新 Key、读取成员邮箱、修改账号或注销账号。明文仅展示这一次，请妥善保存。"}
              </p>
              {keyNameError && (
                <p role="alert" className="text-[11px] text-[#DC2626]">
                  {keyNameError}
                </p>
              )}
              {plainKey && (
                <div className="p-3 rounded-xl bg-[#059669]/10 border border-[#059669]/30 text-xs space-y-2">
                  <div className="font-semibold text-[#059669]">密钥已创建，请立即复制保存（仅展示一次）：</div>
                  <code className="block font-mono break-all select-all">{plainKey}</code>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyPlainKey}
                      className="px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-emerald-500 text-white text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors"
                    >
                      {copiedPlain ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedPlain ? "已复制" : "复制密钥"}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPlainKey}
                      className="px-3 py-1.5 rounded-lg border border-[#059669]/40 text-[#059669] text-[11px] font-medium inline-flex items-center gap-1.5 hover:bg-[#059669]/10 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      下载 txt
                    </button>
                    <span className={`text-[11px] ${subtleText}`}>关闭页面后无法再次查看明文</span>
                  </div>
                </div>
              )}
            </section>

            <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {language === "en" ? `API Keys (${keys.length})` : `已创建的 Key (${keys.length})`}
                </h2>
                <button
                  type="button"
                  onClick={loadKeys}
                  disabled={keysLoading}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:bg-slate-500/10 transition-colors disabled:opacity-50"
                  title={language === "en" ? "Refresh usage status (last-used time is not pushed in real time)" : "刷新使用状态（最近使用时间不会实时推送，需手动刷新）"}
                >
                  {keysLoading ? (language === "en" ? "Refreshing..." : "刷新中...") : (language === "en" ? "Refresh status" : "刷新状态")}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <input
                  type="search"
                  value={keySearch}
                  onChange={(e) => {
                    setKeySearch(e.target.value);
                    setKeyPage(1);
                  }}
                  placeholder={language === "en" ? "Search by name or prefix…" : "按名称或前缀搜索…"}
                  aria-label={language === "en" ? "Search API keys by name or prefix" : "按名称或前缀搜索 API Key"}
                  className={`flex-1 min-w-[180px] ${inputCls}`}
                />
                <label className={`inline-flex items-center gap-1.5 text-[11px] ${subtleText}`}>
                  <span>{language === "en" ? "Per page" : "每页"}</span>
                  <select
                    value={keyPageSize}
                    onChange={(e) => {
                      setKeyPageSize(Number(e.target.value) as 10 | 20);
                      setKeyPage(1);
                    }}
                    className={`px-2 py-1.5 rounded-lg border bg-transparent ${darkMode ? "border-slate-700" : "border-slate-300"}`}
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                  </select>
                </label>
              </div>
              <AsyncListState
                loading={keysLoading}
                error={keysError}
                hasData={keys.length > 0}
                isEmpty={keys.length === 0}
                onRetry={() => void loadKeys()}
                compact
                emptyNode={<p className={`text-xs py-3 text-center ${subtleText}`}>{language === "en" ? "No API keys yet" : "暂无 API Key"}</p>}
              >
                {pagedKeys.length === 0 ? (
                  <p className={`text-xs py-3 text-center ${subtleText}`}>
                    {language === "en" ? "No keys match the search" : "没有匹配的 API Key"}
                  </p>
                ) : (
                <div className="space-y-2">
                  {pagedKeys.map((k) => (
                    <div
                      key={k.id}
                      className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-medium break-all">
                          {k.name}{" "}
                          <span className="font-mono opacity-60">({k.keyPrefix}…)</span>
                        </div>
                        <div className={`text-[11px] ${subtleText}`}>
                          {language === "en" ? "Status" : "状态"}：{k.revoked ? (language === "en" ? "Revoked" : "已吊销") : (language === "en" ? "Active" : "启用中")} · {language === "en" ? "Scopes" : "权限范围"}：{scopeShortLabel(k.scopes)}
                        </div>
                        <div className={`text-[11px] tabular-nums ${subtleText}`}>
                          {language === "en" ? "Expires" : "到期时间"}：{k.expiresAt ? formatKeyTime(k.expiresAt) : (language === "en" ? "Never" : "永不过期")} · {language === "en" ? "Created" : "创建于"}：{formatKeyTime(k.createdAt)}
                        </div>
                        <div className={`text-[11px] tabular-nums ${subtleText}`}>
                          {language === "en" ? "Last used" : "最近使用"}：{k.lastUsedAt ? formatKeyTime(k.lastUsedAt) : (language === "en" ? "Never used" : "从未使用")}
                          {" · "}{language === "en" ? "Total calls" : "累计调用"}：{k.callCount ?? 0}
                          {" · "}{language === "en" ? "Monthly quota" : "月度配额"}：{k.monthlyQuota != null ? (language === "en" ? `${k.monthlyQuota}/mo` : `${k.monthlyQuota} 次/月`) : (language === "en" ? "Unlimited" : "不限")}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isViewer}
                          onClick={() => openEditKey(k)}
                          title={
                            k.revoked
                              ? (language === "en" ? "Revoked keys cannot be edited; create a new one instead" : "已吊销的 Key 不可编辑，请重新创建")
                              : (language === "en" ? "Edit name, scopes, expiry and monthly quota" : "编辑名称、权限范围、有效期与月度配额")
                          }
                          aria-label={`${language === "en" ? "Edit" : "编辑"} ${k.name}`}
                          className={`px-2 py-1 rounded-lg border text-[10px] inline-flex items-center gap-1 transition-colors disabled:opacity-40 ${
                            k.revoked
                              ? "border-slate-300 dark:border-slate-700 text-slate-400"
                              : "border-[#2563EB]/40 text-[#2563EB] hover:bg-[#2563EB]/10"
                          }`}
                        >
                          <Pencil className="w-3 h-3" />
                          {language === "en" ? "Edit" : "编辑"}
                        </button>
                        {!k.revoked ? (
                          <button
                            type="button"
                            disabled={isViewer}
                            onClick={() => setRevokeTarget(k)}
                            className="px-2 py-1 rounded-lg border border-[#DC2626]/40 text-[#DC2626] text-[10px] hover:bg-[#DC2626]/10 transition-colors shrink-0 disabled:opacity-40"
                            aria-label={`吊销 ${k.name}`}
                            title={language === "en" ? "Revoke this key (integrations stop working immediately)" : "吊销该 Key（吊销后接入立即失效）"}
                          >
                            {language === "en" ? "Revoke" : "吊销"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isViewer}
                            onClick={() => setPurgeTarget(k)}
                            className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors shrink-0 disabled:opacity-40"
                            aria-label={`删除已吊销的 Key ${k.name}`}
                            title={language === "en" ? "Delete this revoked key record" : "删除这条已吊销的 Key 记录"}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                )}
              </AsyncListState>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                <span className={`tabular-nums ${subtleText}`}>
                  {language === "en"
                    ? `Page ${currentKeyPage} / ${keyTotalPages} · ${filteredKeys.length} key(s)`
                    : `第 ${currentKeyPage} / ${keyTotalPages} 页 · 共 ${filteredKeys.length} 个 Key`}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={currentKeyPage <= 1}
                    onClick={() => setKeyPage(Math.max(1, currentKeyPage - 1))}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    {language === "en" ? "Previous" : "上一页"}
                  </button>
                  <button
                    type="button"
                    disabled={currentKeyPage >= keyTotalPages}
                    onClick={() => setKeyPage(Math.min(keyTotalPages, currentKeyPage + 1))}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    {language === "en" ? "Next" : "下一页"}
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      <ConfirmDialog
        open={sessionRevokeTarget != null}
        title="注销设备会话"
        description={`确定注销「${deviceLabel(sessionRevokeTarget?.userAgent)}」的登录会话吗？该设备需要重新登录。`}
        confirmLabel="注销"
        danger
        busy={sessionRevokeBusy}
        onConfirm={handleRevokeSession}
        onCancel={() => !sessionRevokeBusy && setSessionRevokeTarget(null)}
      />
      <ConfirmDialog
        open={revokeOthersOpen}
        title="退出其他设备"
        description={`将注销除当前设备外的其他 ${sessions.filter((s) => !s.current).length} 个登录会话，其他设备需重新登录。`}
        confirmLabel="退出其他设备"
        danger
        busy={revokeOthersBusy}
        onConfirm={handleRevokeOtherSessions}
        onCancel={() => !revokeOthersBusy && setRevokeOthersOpen(false)}
      />
      <ConfirmDialog
        open={staleCleanupOpen}
        title="清理历史命令行会话"
        description={`将批量删除超过 30 天未活跃的命令行/API 客户端会话（当前共 ${cliSessions.length} 条命令行记录），当前浏览器设备不受影响。`}
        confirmLabel="清理"
        busy={staleCleanupBusy}
        onConfirm={handleCleanupStaleSessions}
        onCancel={() => !staleCleanupBusy && setStaleCleanupOpen(false)}
      />
      <ConfirmDialog
        open={deleteAccountOpen}
        title="注销账号"
        description="注销账号将永久删除你的个人数据，此操作不可逆。若你是团队所有者，需先转让所有权或按团队规则处理。"
        confirmLabel="永久注销"
        danger
        busy={deletingAccount}
        busyLabel="正在注销…"
        requireText={profile?.username || username || ""}
        confirmDisabled={!accountPassword}
        onConfirm={handleDeleteAccount}
        onCancel={() => !deletingAccount && setDeleteAccountOpen(false)}
      >
        <input
          type="password"
          value={accountPassword}
          onChange={(e) => setAccountPassword(e.target.value)}
          disabled={deletingAccount}
          placeholder="当前登录密码"
          aria-label="当前登录密码"
          autoComplete="current-password"
          className={`w-full h-10 px-3 text-sm rounded-xl bg-transparent border focus:outline-none focus:border-[#2563EB] ${darkMode ? "border-slate-700" : "border-slate-300"}`}
        />
      </ConfirmDialog>
      <ConfirmDialog
        open={revokeTarget != null}
        title="吊销 API Key"
        description={`确定要吊销「${revokeTarget?.name ?? ""}」吗？使用该 Key 的接入将立即失效。`}
        confirmLabel="吊销"
        danger
        onConfirm={handleRevokeKey}
        onCancel={() => setRevokeTarget(null)}
      />
      <ConfirmDialog
        open={purgeTarget != null}
        title="删除 API Key"
        description={`确定要永久删除已吊销的「${purgeTarget?.name ?? ""}」吗？仅删除记录，不影响其他 Key。`}
        confirmLabel="删除"
        danger
        onConfirm={handlePurgeKey}
        onCancel={() => setPurgeTarget(null)}
      />
      {editKeyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => !savingKeyEdit && setEditKeyTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={language === "en" ? "Edit API Key" : "编辑 API Key"}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {language === "en" ? `Edit API Key · ${editKeyTarget.keyPrefix}…` : `编辑 API Key · ${editKeyTarget.keyPrefix}…`}
              </h3>
              <button
                type="button"
                onClick={() => !savingKeyEdit && setEditKeyTarget(null)}
                disabled={savingKeyEdit}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 disabled:opacity-40"
                aria-label={language === "en" ? "Close" : "关闭"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block text-xs space-y-1">
              <span className={subtleText}>{language === "en" ? "Name (1–128 characters)" : "名称（1–128 个字符）"}</span>
              <input
                value={editKeyName}
                maxLength={128}
                onChange={(e) => { setEditKeyName(e.target.value); if (editKeyError) setEditKeyError(""); }}
                className={`w-full ${inputCls}`}
              />
            </label>

            <div className="space-y-1.5">
              <span className={`text-xs ${subtleText}`}>{language === "en" ? "Permission scopes (at least one)" : "权限范围（至少保留一项）"}</span>
              <div className="space-y-1.5">
                {API_KEY_SCOPES.map((sc) => (
                  <label key={sc} className="flex items-center gap-2 text-xs cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editKeyScopes.includes(sc)}
                      onChange={(e) => {
                        setEditKeyScopes((prev) =>
                          e.target.checked ? [...prev, sc] : prev.filter((x) => x !== sc)
                        );
                        if (editKeyError) setEditKeyError("");
                      }}
                    />
                    <span>{language === "en" ? `${SCOPE_SHORT[sc].en} (${sc})` : SCOPE_LABEL_KEY[sc]}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <span className={`block ${subtleText}`}>{language === "en" ? "Expiration" : "有效期"}</span>
              <select
                value={editExpiryMode}
                onChange={(e) => setEditExpiryMode(e.target.value as "never" | "days" | "date")}
                className={`w-full ${inputCls} bg-transparent`}
              >
                <option value="never">{language === "en" ? "Never expires" : "永久有效（不过期）"}</option>
                <option value="days">{language === "en" ? "Expires in N days" : "N 天后到期"}</option>
                <option value="date">{language === "en" ? "Specific expiry time" : "指定到期时间"}</option>
              </select>
              {editExpiryMode === "days" && (
                <input
                  type="number"
                  min={1}
                  max={3650}
                  step={1}
                  value={editExpiryDays}
                  onChange={(e) => setEditExpiryDays(e.target.value)}
                  aria-label={language === "en" ? "Days until expiry" : "到期天数"}
                  className={`w-full ${inputCls}`}
                />
              )}
              {editExpiryMode === "date" && (
                <input
                  type="datetime-local"
                  value={editExpiryDate}
                  onChange={(e) => setEditExpiryDate(e.target.value)}
                  aria-label={language === "en" ? "Expiry date and time" : "到期日期时间"}
                  className={`w-full ${inputCls}`}
                />
              )}
            </div>

            <label className="block text-xs space-y-1">
              <span className={subtleText}>{language === "en" ? "Monthly quota (blank = unlimited)" : "月度配额（留空 = 不限）"}</span>
              <input
                type="number"
                min={1}
                step={1}
                value={editMonthlyQuota}
                onChange={(e) => setEditMonthlyQuota(e.target.value)}
                placeholder={language === "en" ? "Unlimited" : "不限"}
                className={`w-full ${inputCls}`}
              />
            </label>

            {editKeyError && (
              <p role="alert" className="text-xs text-[#DC2626]">{editKeyError}</p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingKeyEdit}
                onClick={() => setEditKeyTarget(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {language === "en" ? "Cancel" : "取消"}
              </button>
              <button
                type="button"
                disabled={savingKeyEdit}
                onClick={() => void handleSaveKeyEdit()}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {savingKeyEdit ? (language === "en" ? "Saving..." : "保存中...") : (language === "en" ? "Save" : "保存")}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* confirmText 用于未来扩展（当前由 requireText 承担） */}
      <span className="hidden">{confirmText}</span>
    </div>
  );
}
