"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, KeyRound, Sparkles } from "lucide-react";
import { api } from "../../lib/api";

export default function ForgotPasswordPage() {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!account.trim()) {
      setError("请输入用户名或邮箱");
      return;
    }
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.forgotPassword(account.trim());
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111827]/90 p-7 space-y-5 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#2563EB]/15 text-blue-400 border border-blue-500/20 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">找回密码</h1>
            <p className="text-xs text-slate-400">通过账号绑定邮箱接收重置链接，或由团队管理员重置</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <label htmlFor="forgot-account" className="block text-xs text-slate-300">
            用户名或邮箱
          </label>
          <input
            id="forgot-account"
            value={account}
            onChange={(e) => {
              setAccount(e.target.value);
              if (error) setError(null);
            }}
            placeholder="输入注册的用户名或绑定邮箱"
            className="w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border border-slate-700/80 focus:outline-none focus:border-[#2563EB]"
          />
          {error && (
            <p className="text-[11px] text-red-400 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              {error}
            </p>
          )}
          {message && (
            <div className="p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 text-xs text-blue-300 leading-relaxed">
              {message}
            </div>
          )}
          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
          >
            {loading ? "提交中..." : "发送重置链接"}
          </button>
        </form>

        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <Link href="/login" className="hover:text-[#2563EB] transition-colors">
            返回登录
          </Link>
          <Link href="/help#reset-password" className="hover:text-[#2563EB] transition-colors">
            查看找回说明
          </Link>
        </div>
        <p className="text-[10px] text-slate-500 flex items-start gap-1.5 leading-relaxed">
          <Sparkles className="w-3 h-3 mt-0.5 shrink-0" />
          若未收到邮件（未绑定邮箱或平台未配置邮件服务），请联系团队所有者/管理员在「团队成员」页为你重置登录密码；全局管理员也可在「管理控制台 → 用户管理」重置。
        </p>
      </div>
    </div>
  );
}
