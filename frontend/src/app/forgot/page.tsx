"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, KeyRound, Sparkles } from "lucide-react";
import { api } from "../../lib/api";
import { AutoTranslate } from "../../components/AutoTranslate";

const ATTEMPT_TIMEOUTS = [60_000, 150_000];
const FORGOT_UNIFIED_MESSAGE = "如果该账号已绑定有效邮箱，重置链接将在稍后发送。若长时间未收到，请联系管理员重置密码。";

export default function ForgotPasswordPage() {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(false);
  /** 水合完成前禁用提交：避免原生 GET 表单提交把输入带入 URL（P2-13） */
  const [mounted, setMounted] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (!loading) {
      setElapsed(0);
      return;
    }
    const timer = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [loading]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mounted) return;
    if (!account.trim()) {
      setError("请输入用户名或邮箱");
      return;
    }
    setLoading(true);
    setError(null);
    setMessage(null);
    setRetryNotice(null);
    try {
      let res: Awaited<ReturnType<typeof api.forgotPassword>> | null = null;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < ATTEMPT_TIMEOUTS.length; attempt++) {
        try {
          res = await api.forgotPassword(account.trim(), { timeoutMs: ATTEMPT_TIMEOUTS[attempt] });
          break;
        } catch (err) {
          lastErr = err;
          const text = err instanceof Error ? err.message : "";
          const isTimeout = /超时|唤醒|timeout|timed out|abort|不可用/i.test(text);
          if (attempt === 0 && isTimeout) {
            setRetryNotice("请求超时，云端免费实例可能正在唤醒（约需 2–4 分钟），正在自动重试并继续等待，请勿关闭页面...");
            continue;
          }
          throw err;
        }
      }
      if (!res) throw lastErr instanceof Error ? lastErr : new Error("提交失败，请稍后重试");
      // 固定防枚举文案：不展示随投递结果变化的 mailAvailable/差异文案
      void res;
      setMessage(FORGOT_UNIFIED_MESSAGE);
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败，请稍后重试");
    } finally {
      setLoading(false);
      setRetryNotice(null);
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

        <form onSubmit={handleSubmit} method="post" className="space-y-3">
          <label htmlFor="forgot-account" className="block text-xs text-slate-300">
            用户名或邮箱
          </label>
          <input
            id="forgot-account"
            value={account}
            disabled={!mounted}
            aria-busy={!mounted}
            onChange={(e) => {
              setAccount(e.target.value);
              if (error) setError(null);
            }}
            placeholder={mounted ? "输入注册的用户名或绑定邮箱" : "页面加载中，请稍候…"}
            className="w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border border-slate-700/80 focus:outline-none focus:border-[#2563EB] disabled:opacity-60 disabled:cursor-wait"
          />
          {!mounted && (
            <p className="text-[11px] text-slate-500" role="status">正在初始化表单，加载完成前暂不可输入，避免内容丢失…</p>
          )}
          {error && (
            <p className="text-[11px] text-red-400 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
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
            disabled={loading || !mounted}
            className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
          >
            {loading ? `提交中...${elapsed > 0 ? ` 已等待 ${elapsed} 秒` : ""}` : "发送重置链接"}
          </button>
          {loading && elapsed >= 3 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 leading-relaxed space-y-1">
              <p>
                正在唤醒后端服务（免费云实例休眠后首次唤醒约需 2–4 分钟），已等待 {elapsed} 秒，请勿关闭页面...
              </p>
              {retryNotice && <p>{retryNotice}</p>}
            </div>
          )}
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
          若未收到邮件（未绑定邮箱或平台未配置邮件服务），请联系团队所有者/管理员在「团队成员」页（团队概况与管理入口）为你重置登录密码；全局管理员也可在「管理控制台 → 用户管理」重置。单成员团队无法由他人重置时，可联系全局管理员协助。
        </p>
      </div>
      <AutoTranslate />
    </div>
  );
}
