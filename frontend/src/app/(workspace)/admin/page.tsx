"use client";

import React, { useEffect, useState } from "react";
import { BarChart3, KeyRound, Menu, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { api } from "../../../lib/api";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

interface AdminUser {
  id: number;
  username: string;
  email: string;
  role: string;
  tenantId: number;
  createdAt: string;
}

export default function AdminPage() {
  const { darkMode, role, setSidebarOpen, showToast } = useWorkspaceStore();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<number | null>(null);
  const [resetResult, setResetResult] = useState<{ username: string; tempPassword: string } | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [userList, statList] = await Promise.all([api.adminListUsers(), api.adminStats()]);
      setUsers(Array.isArray(userList) ? userList : []);
      setStats(statList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载管理数据失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (role === "admin") {
      loadAll();
    } else if (role != null) {
      setLoading(false);
    }
    // role 尚未加载完成时等待
  }, [role]);

  async function handleResetPassword(user: AdminUser) {
    setResettingId(user.id);
    try {
      const res = await api.adminResetPassword(user.id);
      setResetResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重置密码失败");
    } finally {
      setResettingId(null);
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
          <p className={`text-xs ${subtleText}`}>当前账号无权访问管理控制台，请联系管理员。</p>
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
          onClick={loadAll}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 text-xs inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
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
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#2563EB]" />
            全局用量统计
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {statItems.map(({ label, value }) => (
              <div key={label} className={`p-3 rounded-xl border ${darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"}`}>
                <div className={`text-[11px] ${subtleText}`}>{label}</div>
                <div className="text-lg font-semibold tabular-nums mt-0.5">{value ?? "-"}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 用户管理 */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Users className="w-4 h-4 text-[#2563EB]" />
            用户管理 ({users.length})
          </h2>
          {loading ? (
            <p className={`text-xs py-4 text-center ${subtleText}`}>加载中...</p>
          ) : users.length === 0 ? (
            <p className={`text-xs py-4 text-center ${subtleText}`}>暂无用户数据</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={`border-b border-inherit ${subtleText}`}>
                    <th className="py-2.5 pr-4 font-medium">ID</th>
                    <th className="py-2.5 pr-4 font-medium">用户名</th>
                    <th className="py-2.5 pr-4 font-medium">邮箱</th>
                    <th className="py-2.5 pr-4 font-medium">角色</th>
                    <th className="py-2.5 pr-4 font-medium">租户</th>
                    <th className="py-2.5 pr-4 font-medium">操作</th>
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
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => handleResetPassword(u)}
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
          )}
        </section>
      </div>

      {/* 重置密码结果 */}
      {resetResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl ${cardBg}`}>
            <h3 className="text-sm font-semibold">密码已重置</h3>
            <p className={`text-xs ${subtleText}`}>
              用户「{resetResult.username}」的临时密码如下，请立即告知该用户，此窗口关闭后不再显示：
            </p>
            <code className="block p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 font-mono text-sm break-all select-all">
              {resetResult.tempPassword}
            </code>
            <div className="flex justify-end">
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
