"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Crown, KeyRound, LogOut, Menu, Plus, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { api, TenantInvite, UserProfile } from "../../../lib/api";
import {
  fetchTenantInviteHistory,
  TenantInviteHistoryItem,
  TenantMemberWithProfile,
  updateTenantMemberProfile,
} from "../../../lib/teamExtraApi";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AsyncListState } from "../../../components/AsyncListState";
import { passwordStrengthError, PASSWORD_RULE_MESSAGE } from "../../../lib/validation";
import { AVATAR_EMOJI, useWorkspaceStore } from "../../../stores/useWorkspaceStore";

const ROLE_LABELS: Record<string, string> = {
  OWNER: "所有者",
  ADMIN: "管理员",
  MEMBER: "成员",
  VIEWER: "只读成员",
};

const ROLE_LABELS_EN: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
  VIEWER: "Viewer",
};

function roleLabel(role?: string | null, en = false): string {
  if (!role) return en ? "Member" : "成员";
  return en ? ROLE_LABELS_EN[role] ?? role : ROLE_LABELS[role] ?? role;
}

function maskInviteCode(code?: string | null): string {
  if (!code) return "-";
  return code.length > 4 ? `****${code.slice(-4)}` : "****";
}

function formatTime(value?: string | null, en = false): string {
  if (!value) return "-";
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(value);
  const d = new Date(hasZone ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return value.replace("T", " ").slice(0, 19);
  return d.toLocaleString(en ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export default function TeamPage() {
  const { darkMode, language, setSidebarOpen, showToast } = useWorkspaceStore();
  const isEn = language === "en";

  const [me, setMe] = useState<UserProfile | null>(null);
  const [members, setMembers] = useState<TenantMemberWithProfile[]>([]);
  const [memberTotal, setMemberTotal] = useState(0);
  const [memberPage, setMemberPage] = useState(1);
  const [memberQuery, setMemberQuery] = useState("");
  const [appliedMemberQuery, setAppliedMemberQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const memberPageSize = 10;
  const [invites, setInvites] = useState<TenantInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [invitesError, setInvitesError] = useState<string | null>(null);

  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteRole, setInviteRole] = useState("MEMBER");
  const [inviteHours, setInviteHours] = useState(24);
  const [inviteNote, setInviteNote] = useState("");
  const [inviteDepartment, setInviteDepartment] = useState("");
  /** 缺失功能 #1：可选邮箱直发邀请 */
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [mailStatus, setMailStatus] = useState<{ configured: boolean; available: boolean; message: string } | null>(null);
  /** 最近生成的邀请码：在表单下方给出「复制链接」的直接引导 */
  const [latestInviteCode, setLatestInviteCode] = useState<string | null>(null);
  const [latestInviteNotice, setLatestInviteNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [roleBusyId, setRoleBusyId] = useState<number | null>(null);
  const [roleTarget, setRoleTarget] = useState<{ member: TenantMemberWithProfile; nextRole: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TenantMemberWithProfile | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<TenantInvite | null>(null);
  const [resetTarget, setResetTarget] = useState<TenantMemberWithProfile | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const [profileTarget, setProfileTarget] = useState<TenantMemberWithProfile | null>(null);
  const [profileDepartment, setProfileDepartment] = useState("");
  const [profileNote, setProfileNote] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [inviteHistory, setInviteHistory] = useState<TenantInviteHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyStatusFilter, setHistoryStatusFilter] = useState("ALL");
  const [historyOpen, setHistoryOpen] = useState(true);

  const canManage = me != null && (me.role === "admin" || ["OWNER", "ADMIN"].includes(me.tenantRole ?? ""));
  const isOwner = me != null && (me.role === "admin" || me.tenantRole === "OWNER");
  const selfMember = members.find((m) => me?.username === m.username) ?? null;
  const ownerMember = members.find((m) => m.tenantRole === "OWNER") ?? null;
  const selfEmail = selfMember?.email || me?.email || "";
  const ownerEmail = ownerMember?.email || (ownerMember?.username === me?.username ? selfEmail : "") || "";
  const transferCandidates = members.filter(
    (m) => m.username !== me?.username && m.tenantRole !== "OWNER" && !m.disabled
  );
  const canLeaveTeam = memberTotal > 1 && !(isOwner && memberTotal > 0 && me?.tenantRole === "OWNER");
  const leaveDisabledReason =
    memberTotal <= 1
      ? "当前团队仅你一人，无需退出团队"
      : me?.tenantRole === "OWNER"
      ? "你是租户所有者，请先转让所有权后再退出团队"
      : "";

  const [transferTarget, setTransferTarget] = useState<TenantMemberWithProfile | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferPick, setTransferPick] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError(null);
    setInvitesError(null);
    try {
      const profile = await api.me();
      setMe(profile);
      const canMgr = profile != null && (profile.role === "admin" || ["OWNER", "ADMIN"].includes(profile.tenantRole ?? ""));
      if (canMgr) {
        setInvitesLoading(true);
        void loadInviteHistory(true);
      } else {
        setInviteHistory([]);
      }
      const [memberPageRes, inviteList] = await Promise.all([
        api.tenantMembers({
          q: appliedMemberQuery || undefined,
          page: memberPage,
          size: memberPageSize,
        }),
        canMgr ? api.tenantInvites() : Promise.resolve([]),
      ]);
      setMembers(Array.isArray(memberPageRes?.items) ? (memberPageRes.items as TenantMemberWithProfile[]) : []);
      setMemberTotal(memberPageRes?.total ?? 0);
      if (canMgr) {
        setInvites(Array.isArray(inviteList) ? inviteList : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载团队成员失败");
    } finally {
      setLoading(false);
      setInvitesLoading(false);
    }
  }

  async function loadInvitesOnly() {
    if (!canManage) return;
    setInvitesLoading(true);
    setInvitesError(null);
    try {
      const list = await api.tenantInvites();
      setInvites(Array.isArray(list) ? list : []);
    } catch (err) {
      setInvitesError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setInvitesLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedMemberQuery, memberPage]);

  useEffect(() => {
    if (!showInviteForm || !canManage) return;
    let cancelled = false;
    api
      .tenantMailStatus()
      .then((status) => {
        if (!cancelled) setMailStatus(status);
      })
      .catch(() => {
        // 邮件状态探测失败不阻断邀请流程
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showInviteForm, canManage]);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    // 缺失功能 #1：可选邮箱直发邀请；填写时先做格式校验
    const email = inviteEmail.trim();
    if (email && (email.length > 128 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) {
      setInviteError("邮箱格式不正确，请填写如 name@company.com；也可留空仅生成邀请链接");
      return;
    }
    setInviteError("");
    setCreatingInvite(true);
    try {
      const res = await api.createTenantInvite(
        inviteRole,
        inviteHours,
        inviteNote.trim(),
        inviteDepartment.trim(),
        email || undefined
      );
      setInvites((prev) => [
        {
          id: res.id,
          code: res.code,
          role: res.role,
          email: res.email ?? (email || null),
          note: res.note ?? null,
          department: res.department ?? null,
          // P1-4：立即按有效期计算过期时间，避免列表初始渲染出现「过期：-」
          expiresAt: new Date(Date.now() + res.expiresInHours * 3600 * 1000).toISOString(),
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setInvites((prev) => prev.filter((i) => i.id !== res.id));
      if (typeof res.mailConfigured === "boolean" && typeof res.mailAvailable === "boolean") {
        setMailStatus({
          configured: res.mailConfigured,
          available: res.mailAvailable,
          message: res.mailAvailable
            ? "邮件服务可用，填写邮箱后将尝试直发邀请邮件"
            : res.mailConfigured
            ? "邮件服务当前暂不可用，邀请将生成邀请链接，请复制链接发送给成员"
            : "当前未配置邮件服务，邀请将生成邀请链接，请复制链接发送给成员",
        });
      }
      const emailNotice = res.emailSent
        ? `邀请邮件已发送至 ${res.email ?? email}`
        : res.emailQueued
        ? (res.emailNotice ?? "邀请邮件已提交异步投递，请复制邀请链接备用")
        : (res.emailError ?? (email ? "邮件服务未配置或发送失败，请复制链接发给对方" : null));
      if (res.emailSent) {
        showToast(`邀请邮件已发送至 ${res.email ?? email}`, "success");
      } else if (res.emailQueued) {
        showToast(res.emailNotice ?? "邀请邮件已提交异步投递，请复制邀请链接备用", "info");
      } else if (email) {
        showToast(`邀请码已生成：${res.code}（${emailNotice ?? "请复制链接发给对方"}）`, res.mailAvailable === false ? "info" : res.emailError ? "error" : "success");
      } else {
        showToast(`邀请码已生成：${res.code}`, "success");
      }
      setInviteNote("");
      setInviteDepartment("");
      setInviteEmail("");
      setLatestInviteCode(res.code);
      setLatestInviteNotice(emailNotice);
      void loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "生成邀请码失败");
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleCopyInvite(code: string) {
    const link = `${window.location.origin}/register?invite=${code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1800);
      showToast("邀请链接已复制", "success");
    } catch {
      showToast("复制失败，请手动复制邀请码", "error");
    }
  }

  /** P2-8：角色调整先二次确认，避免下拉即生效造成误操作 */
  async function handleConfirmRoleChange() {
    if (!roleTarget) return;
    const { member, nextRole } = roleTarget;
    setRoleTarget(null);
    setRoleBusyId(member.id);
    try {
      await api.updateTenantMemberRole(member.id, nextRole);
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, tenantRole: nextRole } : m))
      );
      showToast(
        isEn
          ? `Member "${member.username}" role updated to ${roleLabel(nextRole, true)}`
          : `成员「${member.username}」角色已更新为${roleLabel(nextRole, false)}`,
        "success"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新成员角色失败");
    } finally {
      setRoleBusyId(null);
    }
  }

  async function handleRemoveMember() {
    if (!removeTarget) return;
    const target = removeTarget;
    setRemoveTarget(null);
    try {
      await api.removeTenantMember(target.id);
      setMembers((prev) => prev.filter((m) => m.id !== target.id));
      setMemberTotal((prev) => Math.max(0, prev - 1));
      showToast(`已移除成员「${target.username}」`, "success");
      if (members.length <= 1 && memberPage > 1) {
        setMemberPage((p) => Math.max(1, p - 1));
      } else {
        void loadAll();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "移除成员失败");
    }
  }

  async function handleResetMemberPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    if (!resetPassword) {
      setResetError("请输入新密码");
      return;
    }
    const pwdErr = passwordStrengthError(resetPassword);
    if (pwdErr) {
      setResetError(pwdErr);
      return;
    }
    setResetBusy(true);
    setResetError(null);
    try {
      await api.resetTenantMemberPassword(resetTarget.id, resetPassword);
      showToast(`已重置「${resetTarget.username}」的登录密码，其现有会话已失效`, "success");
      setResetTarget(null);
      setResetPassword("");
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "重置密码失败");
    } finally {
      setResetBusy(false);
    }
  }

  async function loadInviteHistory(canMgrFlag: boolean = canManage) {
    if (!canMgrFlag) {
      setInviteHistory([]);
      return;
    }
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await fetchTenantInviteHistory();
      setInviteHistory(Array.isArray(list) ? list : []);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : isEn ? "Failed to load invite history" : "加载邀请历史失败");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleRevokeInvite() {
    if (!revokeTarget) return;
    const target = revokeTarget;
    setRevokeTarget(null);
    try {
      await api.revokeTenantInvite(target.id);
      setInvites((prev) => prev.filter((i) => i.id !== target.id));
      showToast(isEn ? "Invite revoked" : "邀请码已撤销", "success");
      void loadInvitesOnly();
      void loadInviteHistory(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : isEn ? "Failed to revoke invite" : "撤销邀请失败");
    }
  }

  function openProfileModal(member: TenantMemberWithProfile) {
    setProfileTarget(member);
    setProfileDepartment(member.department ?? "");
    setProfileNote(member.note ?? "");
    setProfileError(null);
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profileTarget) return;
    const dept = profileDepartment.trim();
    const note = profileNote.trim();
    if (dept.length > 64 || note.length > 255) {
      setProfileError(isEn ? "Department must be ≤ 64 chars and note ≤ 255 chars" : "部门不超过 64 字，备注不超过 255 字");
      return;
    }
    setProfileBusy(true);
    setProfileError(null);
    try {
      const updated = await updateTenantMemberProfile(profileTarget.id, {
        department: dept || null,
        note: note || null,
      });
      const nextDept = updated?.department !== undefined ? updated.department : dept || null;
      const nextNote = updated?.note !== undefined ? updated.note : note || null;
      setMembers((prev) =>
        prev.map((m) =>
          m.id === profileTarget.id
            ? { ...m, ...(updated && typeof updated === "object" ? updated : {}), department: nextDept, note: nextNote }
            : m
        )
      );
      setProfileTarget(null);
      showToast(isEn ? "Member profile updated" : "成员档案已更新", "success");
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : isEn ? "Failed to update member profile" : "保存成员档案失败");
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleTransferOwnership() {
    if (!transferTarget) return;
    const target = transferTarget;
    setTransferBusy(true);
    try {
      await api.transferTenantOwnership(target.id);
      setTransferTarget(null);
      showToast(`已将所有者转让给「${target.username}」，你已调整为管理员`, "success");
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "转让所有权失败");
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleLeaveTeam() {
    setLeaveBusy(true);
    try {
      await api.leaveTenant();
      setLeaveOpen(false);
      showToast("已退出当前团队并恢复为个人租户", "success");
      setMemberPage(1);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "退出团队失败");
    } finally {
      setLeaveBusy(false);
    }
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";

  const departmentOptions = Array.from(
    new Set([
      ...members.map((m) => (m.department ?? "").trim()).filter((d): d is string => Boolean(d)),
      ...(departmentFilter ? [departmentFilter] : []),
    ])
  ).sort((a, b) => a.localeCompare(b));
  const displayedMembers = departmentFilter
    ? members.filter((m) => (m.department ?? "").trim() === departmentFilter)
    : members;
  const hasMemberFilter = Boolean(appliedMemberQuery || departmentFilter);
  const clearMemberFilters = () => {
    setMemberQuery("");
    setAppliedMemberQuery("");
    setDepartmentFilter("");
    setMemberPage(1);
  };

  const filteredInviteHistory = inviteHistory.filter((item) => {
    if (historyStatusFilter === "ALL") return true;
    return String(item.status || "").toUpperCase() === historyStatusFilter;
  });

  const historyStatusMeta = (status: string): { label: string; cls: string } => {
    switch (String(status || "").toUpperCase()) {
      case "PENDING":
        return { label: isEn ? "Pending" : "待使用", cls: "bg-[#D97706]/15 text-[#D97706]" };
      case "USED":
        return { label: isEn ? "Used" : "已使用", cls: "bg-[#059669]/15 text-[#059669]" };
      case "REVOKED":
        return { label: isEn ? "Revoked" : "已撤销", cls: "bg-[#DC2626]/15 text-[#DC2626]" };
      case "EXPIRED":
        return { label: isEn ? "Expired" : "已过期", cls: "bg-slate-500/15 text-slate-500 dark:text-slate-400" };
      default:
        return { label: status || (isEn ? "Unknown" : "未知"), cls: "bg-slate-500/15 text-slate-500" };
    }
  };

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
              <Users className="w-4 h-4 text-[#2563EB]" />
              团队成员
            </h1>
            <p className={`text-[11px] ${subtleText}`}>同一租户共享知识库与工具，按角色控制权限</p>
          </div>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowInviteForm((v) => !v)}
            className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            邀请成员
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-4xl w-full mx-auto space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626]">
            {error}
          </div>
        )}

        {!canManage && me && (
          <div className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${cardBg}`}>
            <ShieldCheck className={`w-4 h-4 shrink-0 mt-0.5 ${subtleText}`} />
            <span className={subtleText}>
              {isEn
                ? `You are a ${roleLabel(me.tenantRole ?? "MEMBER", true)} and can view team members; member and invite management requires Owner or Admin role.`
                : `当前为${roleLabel(me.tenantRole ?? "MEMBER", false)}，可查看团队成员；成员与邀请管理需所有者或管理员权限。`}
            </span>
          </div>
        )}

        {me && (
          <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                团队概况与管理入口
              </h2>
              <span data-no-i18n className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#2563EB]/12 text-[#2563EB]">
                {roleLabel(me.tenantRole ?? "MEMBER", isEn)}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
              <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
                <div className={subtleText}>租户所有者</div>
                <div className="mt-1 text-xs font-medium">
                  {ownerMember?.username ?? me.username}
                  {ownerMember?.username === me.username || !ownerMember ? "（我）" : ""}
                </div>
                <div className={`mt-1 ${subtleText} break-all`}>
                  所有者邮箱：
                  {ownerEmail ? (
                    ownerEmail
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400">
                      未填写邮箱，可在「设置 → 个人资料」中补充
                    </span>
                  )}
                </div>
              </div>
              <div className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
                <div className={subtleText}>团队规模</div>
                <div className="mt-1 text-xs font-medium">{`共 ${memberTotal} 名成员`}</div>
                <div className={`mt-1 ${subtleText}`}>
                  {memberTotal <= 1
                    ? "当前仅你一人：可点击右上角「邀请成员」添加同事；单成员团队无需退出，也不可转让所有权。"
                    : "所有者可转让所有权；非所有者可退出团队并恢复为个人租户。"}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2 pt-1">
              {isOwner && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-[11px] space-y-1 block">
                    <span className={subtleText}>转让所有权给成员</span>
                    <select
                      value={transferPick}
                      onChange={(e) => setTransferPick(e.target.value)}
                      disabled={transferCandidates.length === 0 || transferBusy}
                      className="px-2.5 py-1.5 text-xs rounded-lg bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] disabled:opacity-50"
                    >
                      <option value="" className="bg-slate-900 text-slate-100">
                        {transferCandidates.length === 0 ? "暂无可转让的其他成员" : "选择成员"}
                      </option>
                      {transferCandidates.map((m) => (
                        <option key={m.id} value={String(m.id)} className="bg-slate-900 text-slate-100">
                          {m.username}{m.nickname ? `（${m.nickname}）` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={!transferPick || transferBusy}
                    onClick={() => {
                      const target = transferCandidates.find((m) => String(m.id) === transferPick);
                      if (target) setTransferTarget(target);
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] hover:text-[#2563EB] disabled:opacity-50 inline-flex items-center gap-1.5"
                    title={transferCandidates.length === 0 ? "需要至少一名未禁用的其他成员才能转让所有权" : "确认后你将调整为管理员"}
                  >
                    <Crown className="w-3.5 h-3.5" />
                    转让所有权
                  </button>
                </div>
              )}
              <div className="flex flex-col items-start gap-1">
                <button
                  type="button"
                  disabled={!canLeaveTeam || leaveBusy}
                  onClick={() => setLeaveOpen(true)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-[#DC2626]/40 text-[#DC2626] hover:bg-[#DC2626]/10 disabled:opacity-50 disabled:hover:bg-transparent inline-flex items-center gap-1.5"
                  title={leaveDisabledReason || "退出后恢复为个人租户，团队内数据不再可见"}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  退出当前团队
                </button>
                {leaveDisabledReason && (
                  <span className={`text-[10px] ${subtleText}`}>{leaveDisabledReason}</span>
                )}
              </div>
            </div>
          </section>
        )}

        {showInviteForm && canManage && (
          <form onSubmit={handleCreateInvite} noValidate className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
            <div className="text-xs font-semibold">生成邀请码</div>
            {/* 缺失内容 #5：邀请使用步骤说明；P2-11：文案与邮件服务真实状态一致，不再无条件承诺「邮件直发」 */}
            <ol className={`text-[11px] leading-relaxed space-y-0.5 list-decimal list-inside ${subtleText}`}>
              <li>选择角色与有效期后点击「生成邀请码」；</li>
              <li>
                复制生成的邀请链接，通过任意渠道（微信 / 邮件等）发给同事；
                {mailStatus == null
                  ? "也可填写对方邮箱，平台邮件服务可用时将自动直发邀请邮件；"
                  : mailStatus.configured && mailStatus.available
                  ? "也可直接填写对方邮箱，系统将自动直发邀请邮件；"
                  : "平台邮件服务未配置或暂不可用，请以复制链接方式发送（填写邮箱仅作记录，不会直发邮件）；"}
              </li>
              <li>同事打开链接进入注册页，邀请码自动带入，设置用户名密码后即自动加入团队并共享知识库与工具。</li>
            </ol>
            <p className={`text-[11px] ${subtleText}`}>
              {isEn
                ? "Department and note are automatically applied to the member's profile when they join via the invite, and can be adjusted anytime."
                : "部门与备注将在成员通过邀请加入后自动带入档案，可随时调整。"}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-[11px] space-y-1 block">
                <span className={subtleText}>加入后的角色</span>
                <select
                  value={inviteRole}
                  data-no-i18n
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="MEMBER" className="bg-slate-900 text-slate-100">{isEn ? "Member (read/write)" : "成员（可读写）"}</option>
                  <option value="VIEWER" className="bg-slate-900 text-slate-100">{isEn ? "Viewer" : "只读成员"}</option>
                  {isOwner && (
                    <option value="ADMIN" className="bg-slate-900 text-slate-100">{isEn ? "Admin (manage members)" : "管理员（可管理成员）"}</option>
                  )}
                </select>
              </label>
              <label className="text-[11px] space-y-1 block">
                <span className={subtleText}>有效期</span>
                <select
                  value={inviteHours}
                  onChange={(e) => setInviteHours(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value={1} className="bg-slate-900 text-slate-100">1 小时</option>
                  <option value={24} className="bg-slate-900 text-slate-100">24 小时</option>
                  <option value={72} className="bg-slate-900 text-slate-100">3 天</option>
                  <option value={168} className="bg-slate-900 text-slate-100">7 天</option>
                </select>
                <span className={`block text-[10px] ${subtleText}`}>团队邀请有效期 1–168 小时（不支持永久）</span>
              </label>
              <label className="text-[11px] space-y-1 block">
                <span className={subtleText}>{isEn ? "Note (optional, ≤255 chars)" : "备注（可选，最长 255 字）"}</span>
                <input
                  value={inviteNote}
                  onChange={(e) => setInviteNote(e.target.value)}
                  maxLength={255}
                  placeholder={isEn ? "e.g. New hire" : "如：新同事入职"}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
              </label>
              <label className="text-[11px] space-y-1 block">
                <span className={subtleText}>{isEn ? "Department (optional, ≤64 chars)" : "部门（可选，最长 64 字）"}</span>
                <input
                  value={inviteDepartment}
                  onChange={(e) => setInviteDepartment(e.target.value)}
                  maxLength={64}
                  placeholder={isEn ? "e.g. Product" : "如：产品部"}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
              </label>
              <label className="text-[11px] space-y-1 block sm:col-span-2">
                <span className={subtleText}>邮箱（可选）</span>
                <input
                  type="email"
                  value={inviteEmail}
                  aria-invalid={!!inviteError}
                  onChange={(e) => {
                    setInviteEmail(e.target.value);
                    if (inviteError) setInviteError("");
                  }}
                  maxLength={128}
                  placeholder="colleague@company.com"
                  title="填写后若平台邮件服务可用，邀请邮件将自动发送至该邮箱；未填写则复制邀请链接发送"
                  className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none ${
                    inviteError
                      ? "border-[#DC2626] focus:border-[#DC2626]"
                      : "border-slate-300 dark:border-slate-700 focus:border-[#2563EB]"
                  }`}
                />
                {inviteError && (
                  <span role="alert" className="block text-[11px] text-[#DC2626]">
                    {inviteError}
                  </span>
                )}
                {mailStatus && !mailStatus.available ? (
                  <span className="block text-[11px] text-[#D97706] dark:text-[#FBBF24]">
                    {mailStatus.message}（无需等待邮件发送结果，生成后请直接复制邀请链接）
                  </span>
                ) : (
                  <span className={subtleText}>
                    {mailStatus?.available
                      ? mailStatus.message
                      : "填写后若平台邮件服务可用，邀请邮件将自动发送至该邮箱；未填写则复制邀请链接发送。"}
                  </span>
                )}
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowInviteForm(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={creatingInvite}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingInvite ? "生成并发送中..." : "生成邀请码"}
              </button>
            </div>
            {creatingInvite && inviteEmail.trim() && (
              <p className={`text-[11px] ${subtleText}`}>
                正在生成邀请码并尝试发送邮件，SMTP 响应较慢时最长约需 15 秒，请稍候...
              </p>
            )}
          </form>
        )}

        {/* P2-18：邀请生成后的直接复制引导（不依赖弹窗是否关闭） */}
        {latestInviteCode && (
          <div className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#059669]">邀请码已生成</span>
              <button
                type="button"
                onClick={() => setLatestInviteCode(null)}
                className={`text-[11px] ${subtleText} hover:text-[#DC2626]`}
                aria-label="收起邀请码提示"
              >
                收起
              </button>
            </div>
            <code className="block px-3 py-2 rounded-lg bg-[#059669]/10 border border-[#059669]/30 font-mono text-xs select-all break-all">
              {`${typeof window !== "undefined" ? window.location.origin : ""}/register?invite=${latestInviteCode}`}
            </code>
            {latestInviteNotice && (
              <div className={`text-[11px] ${latestInviteNotice.includes("已发送") ? "text-[#059669]" : "text-amber-600 dark:text-amber-400"}`}>
                {latestInviteNotice}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyInvite(latestInviteCode)}
                className="px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-emerald-500 text-white text-[11px] font-medium"
              >
                {copiedCode === latestInviteCode ? "已复制" : "复制链接"}
              </button>
              <span className={`text-[11px] ${subtleText}`}>
                邀请码一次性使用，过期后需重新生成。
              </span>
            </div>
          </div>
        )}

        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 data-no-i18n className="text-sm font-semibold">
              {isEn ? `Members (${memberTotal})` : `成员（${memberTotal}）`}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={departmentFilter}
                data-no-i18n
                onChange={(e) => setDepartmentFilter(e.target.value)}
                aria-label={isEn ? "Filter by department" : "按部门筛选"}
                className="max-w-[160px] px-2 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              >
                <option value="" className="bg-white dark:bg-slate-900">{isEn ? "All departments" : "全部部门"}</option>
                {departmentOptions.map((dept) => (
                  <option key={dept} value={dept} className="bg-white dark:bg-slate-900">{dept}</option>
                ))}
              </select>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setMemberPage(1);
                  setAppliedMemberQuery(memberQuery.trim());
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder={isEn ? "Search username, nickname or email" : "搜索用户名、昵称或邮箱"}
                  className="w-44 sm:w-52 px-2.5 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px]"
                >
                  {isEn ? "Search" : "搜索"}
                </button>
              </form>
            </div>
          </div>
          <AsyncListState
            loading={loading}
            error={error}
            hasData={displayedMembers.length > 0}
            isEmpty={displayedMembers.length === 0}
            onRetry={() => void loadAll()}
            emptyNode={
              <div className={`py-6 text-center text-xs ${subtleText}`}>
                <div>
                  {appliedMemberQuery
                    ? isEn
                      ? `No members match "${appliedMemberQuery}"`
                      : `未找到与「${appliedMemberQuery}」匹配的成员`
                    : departmentFilter
                    ? isEn
                      ? "No members in this department on this page"
                      : "当前部门下暂无匹配成员"
                    : isEn
                    ? "No members"
                    : "暂无成员"}
                </div>
                {hasMemberFilter && (
                  <button
                    type="button"
                    onClick={clearMemberFilters}
                    className="mt-2 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB]"
                  >
                    {isEn ? "Clear filters" : "清除筛选"}
                  </button>
                )}
              </div>
            }
          >
            <p className={`sm:hidden text-[11px] ${subtleText}`}>
              {isEn ? "Scroll horizontally to view all columns" : "左右滑动表格查看完整列"}
            </p>
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead>
                  <tr className={`border-b border-inherit ${subtleText}`}>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Username" : "用户名"}</th>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Email" : "邮箱"}</th>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Department" : "部门"}</th>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Note" : "备注"}</th>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Role" : "租户角色"}</th>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Status" : "状态"}</th>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Usage" : "用量"}</th>
                    <th className="py-2.5 pr-4 font-medium">{isEn ? "Last login" : "最后登录"}</th>
                    <th className="py-2.5 font-medium">{isEn ? "Actions" : "操作"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-inherit">
                  {displayedMembers.length === 0 && (
                    <tr>
                      <td colSpan={9} className={`py-6 text-center ${subtleText}`}>
                        <div className="space-y-1.5">
                          <div>
                            {appliedMemberQuery
                              ? isEn
                                ? `No members match "${appliedMemberQuery}"`
                                : `未找到与「${appliedMemberQuery}」匹配的成员`
                              : departmentFilter
                              ? isEn
                                ? "No members in this department on this page"
                                : "当前部门下暂无匹配成员"
                              : isEn
                              ? "No members"
                              : "暂无成员"}
                          </div>
                          {hasMemberFilter && (
                            <button
                              type="button"
                              onClick={clearMemberFilters}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB] hover:text-[#2563EB]"
                            >
                              {isEn ? "Clear filters" : "清除筛选"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                  {displayedMembers.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-500/5 transition-colors">
                      <td className="py-2.5 pr-4 font-medium">
                        <div className="flex items-center gap-2">
                          {m.avatar && AVATAR_EMOJI[m.avatar] ? (
                            <span className="w-6 h-6 rounded-full bg-[#2563EB]/15 text-[#2563EB] text-xs flex items-center justify-center shrink-0" aria-hidden="true">
                              {AVATAR_EMOJI[m.avatar]}
                            </span>
                          ) : m.avatar && /^(https?:\/\/|data:)/.test(m.avatar) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={m.avatar} alt={m.username} className="w-6 h-6 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700" />
                          ) : (
                            <span className="w-6 h-6 rounded-full bg-[#2563EB]/15 text-[#2563EB] text-[10px] font-semibold flex items-center justify-center shrink-0">
                              {(m.nickname || m.username || "?").slice(0, 1).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center flex-wrap gap-1">
                              <span>{m.username}</span>
                              {me?.username === m.username && (
                                <span className={`text-[10px] ${subtleText}`}>（我）</span>
                              )}
                            </div>
                            {m.nickname && m.nickname !== m.username && (
                              <div className={`text-[10px] ${subtleText}`}>{m.nickname}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td
                        className={`py-2.5 pr-4 ${subtleText}`}
                        title={m.email ? m.email : "该成员未填写邮箱，可在个人中心补充后展示"}
                      >
                        {m.email || (me?.username === m.username ? "未填写（可在设置补充）" : "未填写")}
                      </td>
                      <td className="py-2.5 pr-4">
                        {m.department ? (
                          <span className="font-medium">{m.department}</span>
                        ) : (
                          <span className={subtleText}>-</span>
                        )}
                      </td>
                      <td className={`py-2.5 pr-4 max-w-[220px] break-words ${subtleText}`} title={m.note ?? undefined}>
                        {m.note || "-"}
                      </td>
                      <td className="py-2.5 pr-4">
                        {isOwner && me?.username !== m.username && m.tenantRole !== "OWNER" ? (
                          <select
                            value={m.tenantRole}
                            data-no-i18n
                            onChange={(e) => {
                              const nextRole = e.target.value;
                              if (nextRole === m.tenantRole) return;
                              setRoleTarget({ member: m, nextRole });
                            }}
                            disabled={roleBusyId === m.id}
                            aria-label={isEn ? `Change role for ${m.username}` : `调整 ${m.username} 的租户角色`}
                            className="px-1.5 py-1 rounded-md text-[10px] bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB] disabled:opacity-50"
                          >
                            <option value="ADMIN" className="bg-slate-900 text-slate-100">{isEn ? "Admin" : "管理员"}</option>
                            <option value="MEMBER" className="bg-slate-900 text-slate-100">{isEn ? "Member" : "成员"}</option>
                            <option value="VIEWER" className="bg-slate-900 text-slate-100">{isEn ? "Viewer" : "只读成员"}</option>
                          </select>
                        ) : (
                          <span data-no-i18n className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#2563EB]/12 text-[#2563EB]">
                            {roleLabel(m.tenantRole, isEn)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            m.disabled ? "bg-[#DC2626]/15 text-[#DC2626]" : "bg-[#059669]/15 text-[#059669]"
                          }`}
                        >
                          {m.disabled ? (isEn ? "Disabled" : "已禁用") : isEn ? "Active" : "正常"}
                        </span>
                      </td>
                      <td className={`py-2.5 pr-4 whitespace-nowrap tabular-nums ${subtleText}`}>
                        {isEn
                          ? `${m.conversationCount ?? 0} chats / ${m.messageCount ?? 0} msgs`
                          : `${m.conversationCount ?? 0} 会话 / ${m.messageCount ?? 0} 消息`}
                      </td>
                      <td className={`py-2.5 pr-4 whitespace-nowrap tabular-nums ${subtleText}`}>
                        {formatTime(m.lastLoginAt, isEn)}
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-1 flex-wrap">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openProfileModal(m)}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] hover:text-[#2563EB] text-[10px] whitespace-nowrap transition-colors"
                              aria-label={isEn ? `Edit profile of ${m.username}` : `编辑成员 ${m.username} 的档案`}
                            >
                              {isEn ? "Edit profile" : "编辑档案"}
                            </button>
                          )}
                        {canManage && m.tenantRole !== "OWNER" && me?.username !== m.username && (
                          <div className="flex items-center gap-0.5">
                            {isOwner && (
                              <button
                                type="button"
                                disabled={m.disabled}
                                onClick={() => setTransferTarget(m)}
                                className="p-1.5 rounded-lg hover:bg-amber-500/15 text-slate-400 hover:text-amber-500 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                                aria-label={`将所有权转让给 ${m.username}`}
                                title={m.disabled ? "已禁用成员不可成为所有者" : "转让所有权给该成员"}
                              >
                                <Crown className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(m);
                                setResetPassword("");
                                setResetError(null);
                              }}
                              className="p-1.5 rounded-lg hover:bg-[#2563EB]/15 text-slate-400 hover:text-[#2563EB] transition-colors"
                              aria-label={`重置成员 ${m.username} 的密码`}
                              title="重置密码"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRemoveTarget(m)}
                              className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] transition-colors"
                              aria-label={`移除成员 ${m.username}`}
                              title="移出团队"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </AsyncListState>
          {memberTotal > memberPageSize && members.length > 0 && (
            <div className="flex items-center justify-between text-[11px]">
              <span className={subtleText}>
                {`第 ${memberPage} / ${Math.max(1, Math.ceil(memberTotal / memberPageSize))} 页 · 共 ${memberTotal} 人`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMemberPage((p) => Math.max(1, p - 1))}
                  disabled={memberPage <= 1}
                  className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  上一页
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMemberPage((p) =>
                      Math.min(Math.max(1, Math.ceil(memberTotal / memberPageSize)), p + 1)
                    )
                  }
                  disabled={memberPage >= Math.ceil(memberTotal / memberPageSize)}
                  className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  下一页
                </button>
              </div>
            </div>
          )}
        </section>

        {canManage && (
          <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 data-no-i18n className="text-sm font-semibold">
                {isEn ? `Active invites (${invites.length})` : `有效邀请（${invites.length}）`}
              </h2>
              <button
                type="button"
                onClick={() => {
                  void loadInvitesOnly();
                  void loadInviteHistory(true);
                }}
                className={`px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] inline-flex items-center gap-1 hover:border-[#2563EB] ${subtleText}`}
                title={isEn ? "Refresh invites" : "刷新邀请码列表"}
              >
                {isEn ? "Refresh" : "刷新"}
              </button>
            </div>
            <p className={`text-[11px] ${subtleText}`}>
              {isEn
                ? "Share the invite link with colleagues. Registering via the link joins them to this team automatically; each code can be used once."
                : "复制邀请链接发给同事，对方通过链接注册后自动加入当前租户；邀请码一次性使用。"}
            </p>
            <AsyncListState
              loading={invitesLoading}
              error={invitesError}
              hasData={invites.length > 0}
              isEmpty={invites.length === 0}
              onRetry={() => void loadInvitesOnly()}
              compact
              emptyNode={<p className={`text-xs py-3 text-center ${subtleText}`}>{isEn ? "No active invites" : "暂无有效邀请码"}</p>}
            >
              <div className="space-y-2">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                      darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-medium">{inv.code}</div>
                      <div className={`text-[11px] mt-0.5 ${subtleText}`}>
                        {isEn
                          ? `Role: ${roleLabel(inv.role, true)} · Expires: ${formatTime(inv.expiresAt, true)}`
                          : `角色：${roleLabel(inv.role, false)} · 过期：${formatTime(inv.expiresAt, false)}`}
                        {inv.email ? (isEn ? ` · Email: ${inv.email}` : ` · 邮箱：${inv.email}`) : ""}
                        {inv.department ? (isEn ? ` · Dept: ${inv.department}` : ` · 部门：${inv.department}`) : ""}
                        {inv.note ? (isEn ? ` · Note: ${inv.note}` : ` · 备注：${inv.note}`) : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(inv.code)}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1"
                      >
                        {copiedCode === inv.code ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedCode === inv.code ? (isEn ? "Copied" : "已复制") : isEn ? "Copy link" : "复制链接"}
                      </button>
                      <a
                        href={`mailto:${encodeURIComponent(inv.email ?? "")}?subject=${encodeURIComponent("邀请加入 NexusRAG 团队")}&body=${encodeURIComponent(
                          `你好，请通过以下链接注册并加入团队：${window.location.origin}/register?invite=${inv.code}`
                        )}`}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[11px] inline-flex items-center gap-1"
                        title="用本机邮件客户端发送邀请"
                      >
                        邮件邀请
                      </a>
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(inv)}
                        className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626]"
                        aria-label="撤销邀请码"
                        title="撤销邀请码"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </AsyncListState>
          </section>
        )}

        {canManage && (
          <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                aria-expanded={historyOpen}
                className="text-sm font-semibold inline-flex items-center gap-1.5 hover:text-[#2563EB] transition-colors"
              >
                <span data-no-i18n>
                  {isEn ? `Invite history (${inviteHistory.length})` : `邀请历史（${inviteHistory.length}）`}
                </span>
                <span className={`text-[11px] font-normal ${subtleText}`}>{historyOpen ? "▲" : "▼"}</span>
              </button>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={historyStatusFilter}
                  data-no-i18n
                  onChange={(e) => setHistoryStatusFilter(e.target.value)}
                  aria-label={isEn ? "Filter invite history by status" : "按状态筛选邀请历史"}
                  className="px-2 py-1 rounded-lg text-[11px] bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="ALL" className="bg-white dark:bg-slate-900">{isEn ? "All statuses" : "全部"}</option>
                  <option value="PENDING" className="bg-white dark:bg-slate-900">{isEn ? "Pending" : "待使用"}</option>
                  <option value="USED" className="bg-white dark:bg-slate-900">{isEn ? "Used" : "已使用"}</option>
                  <option value="REVOKED" className="bg-white dark:bg-slate-900">{isEn ? "Revoked" : "已撤销"}</option>
                  <option value="EXPIRED" className="bg-white dark:bg-slate-900">{isEn ? "Expired" : "已过期"}</option>
                </select>
                <button
                  type="button"
                  disabled={historyLoading}
                  onClick={() => void loadInviteHistory(true)}
                  className={`px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] hover:border-[#2563EB] disabled:opacity-50 ${subtleText}`}
                >
                  {historyLoading ? (isEn ? "Loading..." : "刷新中...") : isEn ? "Refresh" : "刷新"}
                </button>
              </div>
            </div>

            {historyOpen && (
              <>
                {historyError && (
                  <div className="p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#DC2626] flex flex-wrap items-center justify-between gap-2">
                    <span>{historyError}</span>
                    <button
                      type="button"
                      onClick={() => void loadInviteHistory(true)}
                      className="px-2 py-1 rounded-lg border border-[#DC2626]/40 text-[11px]"
                    >
                      {isEn ? "Retry" : "重试"}
                    </button>
                  </div>
                )}
                {!historyError && historyLoading && inviteHistory.length === 0 ? (
                  <p className={`text-xs py-4 text-center ${subtleText}`}>{isEn ? "Loading invite history..." : "正在加载邀请历史..."}</p>
                ) : filteredInviteHistory.length === 0 && !historyError ? (
                  <p className={`text-xs py-3 text-center ${subtleText}`}>
                    {inviteHistory.length === 0
                      ? isEn ? "No invite history yet" : "暂无邀请历史记录"
                      : isEn ? "No invites match this status filter" : "当前筛选状态下暂无邀请记录"}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {filteredInviteHistory.map((item) => {
                      const meta = historyStatusMeta(item.status);
                      return (
                        <div
                          key={item.id}
                          className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                            darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <code className="font-mono font-medium">{maskInviteCode(item.code)}</code>
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-500/12">
                                {roleLabel(item.role ?? "MEMBER", isEn)}
                              </span>
                            </div>
                            <span data-no-i18n className={`px-2 py-0.5 rounded text-[10px] font-semibold ${meta.cls}`}>
                              {meta.label}
                            </span>
                          </div>
                          <div className={`text-[11px] ${subtleText}`}>
                            {item.email ? (isEn ? `Email: ${item.email} · ` : `邮箱：${item.email} · `) : ""}
                            {isEn ? "Dept: " : "部门："}{item.department || "-"}
                            {item.note ? (isEn ? ` · Note: ${item.note}` : ` · 备注：${item.note}`) : ""}
                          </div>
                          <div className={`text-[11px] flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums ${subtleText}`}>
                            <span>{isEn ? `Created: ${formatTime(item.createdAt, true)}` : `创建：${formatTime(item.createdAt, false)}`}</span>
                            <span>{isEn ? `Expires: ${formatTime(item.expiresAt, true)}` : `到期：${formatTime(item.expiresAt, false)}`}</span>
                            <span>{isEn ? `Used: ${formatTime(item.usedAt, true)}` : `使用：${formatTime(item.usedAt, false)}`}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>

      <ConfirmDialog
        open={roleTarget != null}
        title={isEn ? "Change member role" : "调整成员角色"}
        description={
          isEn
            ? `Change team role of "${roleTarget?.member.username ?? ""}" from "${roleLabel(roleTarget?.member.tenantRole, true)}" to "${roleLabel(roleTarget?.nextRole, true)}"? ${
                roleTarget?.nextRole === "VIEWER"
                  ? "Viewers can ask questions and manage their own conversations, but cannot modify knowledge bases, documents, share links, team members, shared evaluations, tool configs or API keys."
                  : ""
              }`
            : `确定将「${roleTarget?.member.username ?? ""}」的团队角色从「${roleLabel(roleTarget?.member.tenantRole, false)}」调整为「${roleLabel(roleTarget?.nextRole, false)}」吗？${
                roleTarget?.nextRole === "VIEWER"
                  ? "只读成员无法修改知识库、文档、分享链接、团队成员、共享评估、工具配置或 API Key，但可正常提问并管理本人会话。"
                  : ""
              }`
        }
        confirmLabel={isEn ? "Confirm" : "确认调整"}
        onConfirm={handleConfirmRoleChange}
        onCancel={() => setRoleTarget(null)}
      />
      <ConfirmDialog
        open={removeTarget != null}
        title="移出团队成员"
        description={`将把「${removeTarget?.username ?? ""}」移出当前团队并恢复为个人租户。其在团队内的会话将不再可见，团队知识库与工具保留。`}
        confirmLabel="确认移除"
        danger
        onConfirm={handleRemoveMember}
        onCancel={() => setRemoveTarget(null)}
      />
      <ConfirmDialog
        open={revokeTarget != null}
        title="撤销邀请码"
        description={`撤销后邀请码「${revokeTarget?.code ?? ""}」立即失效，已加入的成员不受影响。`}
        confirmLabel="确认撤销"
        danger
        onConfirm={handleRevokeInvite}
        onCancel={() => setRevokeTarget(null)}
      />
      <ConfirmDialog
        open={transferTarget != null}
        title="转让租户所有权"
        description={`确定将租户所有权转让给「${transferTarget?.username ?? ""}」吗？转让后对方成为所有者，你将调整为管理员，后续仅对方可转让所有权或退出团队（退出前需再次转让）。`}
        confirmLabel={transferBusy ? "转让中..." : "确认转让"}
        busy={transferBusy}
        danger
        onConfirm={handleTransferOwnership}
        onCancel={() => !transferBusy && setTransferTarget(null)}
      />
      <ConfirmDialog
        open={leaveOpen}
        title="退出当前团队"
        description="退出后你将恢复为个人租户，团队内的会话、知识库与工具将不再可见；此操作不可撤销。"
        confirmLabel={leaveBusy ? "退出中..." : "确认退出"}
        busy={leaveBusy}
        danger
        onConfirm={handleLeaveTeam}
        onCancel={() => !leaveBusy && setLeaveOpen(false)}
      />

      {profileTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => !profileBusy && setProfileTarget(null)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label={isEn ? "Edit member profile" : "编辑成员档案"}
            onSubmit={handleSaveProfile}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}
          >
            <h3 className="text-sm font-semibold">
              {isEn ? `Edit profile · ${profileTarget.username}` : `编辑成员档案 · ${profileTarget.username}`}
            </h3>
            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              {isEn
                ? "Department and note are shown in the member directory and can be adjusted at any time."
                : "部门与备注会展示在成员列表中，可随时调整。"}
            </p>
            <label className="text-[11px] space-y-1 block">
              <span className={subtleText}>{isEn ? "Department (max 64 chars)" : "部门（最长 64 字）"}</span>
              <input
                autoFocus
                value={profileDepartment}
                onChange={(e) => {
                  setProfileDepartment(e.target.value);
                  if (profileError) setProfileError(null);
                }}
                maxLength={64}
                placeholder={isEn ? "e.g. Product" : "如：产品部"}
                className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none ${
                  darkMode ? "border-slate-700" : "border-slate-300"
                } focus:border-[#2563EB]`}
              />
              <span data-no-i18n className={`block text-right text-[10px] tabular-nums ${subtleText}`}>
                {profileDepartment.length}/64
              </span>
            </label>
            <label className="text-[11px] space-y-1 block">
              <span className={subtleText}>{isEn ? "Note (max 255 chars)" : "备注（最长 255 字）"}</span>
              <textarea
                rows={3}
                value={profileNote}
                onChange={(e) => {
                  setProfileNote(e.target.value);
                  if (profileError) setProfileError(null);
                }}
                maxLength={255}
                placeholder={isEn ? "e.g. Onboarding buddy group A" : "如：新员工入职 A 组"}
                className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none resize-none ${
                  darkMode ? "border-slate-700" : "border-slate-300"
                } focus:border-[#2563EB]`}
              />
              <span data-no-i18n className={`block text-right text-[10px] tabular-nums ${subtleText}`}>
                {profileNote.length}/255
              </span>
            </label>
            {profileError && <p role="alert" className="text-[11px] text-[#DC2626]">{profileError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={profileBusy}
                onClick={() => setProfileTarget(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                {isEn ? "Cancel" : "取消"}
              </button>
              <button
                type="submit"
                disabled={profileBusy}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {profileBusy ? (isEn ? "Saving..." : "保存中...") : isEn ? "Save" : "保存"}
              </button>
            </div>
          </form>
        </div>
      )}

      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => !resetBusy && setResetTarget(null)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="重置成员密码"
            onSubmit={handleResetMemberPassword}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}
          >
            <h3 className="text-sm font-semibold">{`重置「${resetTarget.username}」的登录密码`}</h3>
            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              重置后该成员现有登录会话将全部失效，请通过安全渠道将新密码告知对方；对方登录后可在设置中自行修改。
            </p>
            <label className="text-[11px] space-y-1 block">
              <span className={subtleText}>{PASSWORD_RULE_MESSAGE}</span>
              <input
                type="password"
                autoFocus
                value={resetPassword}
                aria-invalid={!!resetError}
                onChange={(e) => {
                  setResetPassword(e.target.value);
                  if (resetError) setResetError(null);
                }}
                maxLength={128}
                placeholder={PASSWORD_RULE_MESSAGE}
                className={`w-full px-3 py-2 text-sm rounded-xl bg-transparent border focus:outline-none ${
                  resetError
                    ? "border-[#DC2626] focus:border-[#DC2626]"
                    : "border-slate-300 dark:border-slate-700 focus:border-[#2563EB]"
                }`}
              />
            </label>
            {resetError && <p className="text-[11px] text-[#DC2626]">{resetError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setResetTarget(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={resetBusy}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {resetBusy ? "重置中..." : "确认重置"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
