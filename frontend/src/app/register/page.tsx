"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Sparkles, UserPlus } from "lucide-react";
import { api } from "../../lib/api";
import { usernameError, passwordStrengthError, PASSWORD_RULE_MESSAGE } from "../../lib/validation";
import { AutoTranslate } from "../../components/AutoTranslate";
import { loadStoredLanguage, useWorkspaceStore } from "../../stores/useWorkspaceStore";

export default function RegisterPage() {
  const router = useRouter();
  const { language, setLanguage, setUsername } = useWorkspaceStore();
  const [form, setForm] = useState({ username: "", email: "", password: "", confirmPassword: "", inviteCode: "" });
  const [touched, setTouched] = useState({ username: false, email: false, password: false, confirmPassword: false });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  /** 水合完成前禁用提交：避免原生 GET 表单提交把账号密码带进 URL（P2-13） */
  const [mounted, setMounted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [coldStartHint, setColdStartHint] = useState(false);
  const [redirectTo, setRedirectTo] = useState("/chat");

  useEffect(() => {
    setMounted(true);
    setLanguage(loadStoredLanguage());
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (invite) setForm((f) => ({ ...f, inviteCode: invite }));
    const redirect = params.get("redirect");
    if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
      setRedirectTo(redirect);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!submitting) {
      setElapsed(0);
      return;
    }
    const timer = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [submitting]);



  function strengthLabel(pwd: string): string {
    let score = 0;
    if (pwd.length >= 6) score++;
    if (pwd.length >= 10) score++;
    if (/[a-zA-Z]/.test(pwd) && /\d/.test(pwd)) score++;
    if (/[A-Z]/.test(pwd) && /[^a-zA-Z0-9]/.test(pwd)) score++;
    if (score <= 1) return "弱";
    if (score === 2) return "中";
    return "强";
  }

  const usernameErrorMsg = touched.username ? usernameError(form.username) : null;
  const usernameInvalid = !!usernameErrorMsg;
  const emailValue = form.email.trim();
  const emailInvalid = touched.email && emailValue.length > 0 && (emailValue.length > 128 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailValue));
  const passwordError = touched.password && form.password.length > 0 ? passwordStrengthError(form.password) : null;
  const passwordEmpty = touched.password && form.password.length === 0;
  const confirmInvalid = touched.confirmPassword && form.confirmPassword !== form.password;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mounted) return;
    setTouched({ username: true, email: true, password: true, confirmPassword: true });
    setError("");
    if (usernameError(form.username)) return;
    if (passwordStrengthError(form.password)) return;
    if (form.confirmPassword !== form.password) return;
    if (emailValue && (emailValue.length > 128 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailValue))) return;
    setSubmitting(true);
    setColdStartHint(false);
    const coldTimer = setTimeout(() => setColdStartHint(true), 3000);
    try {
      const res = await api.register(
        form.username.trim(),
        form.password,
        form.inviteCode.trim() || undefined,
        emailValue || undefined
      );
      localStorage.setItem("nexusrag_user", res.username);
      setUsername(res.username);
      router.replace(redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "注册失败，请稍后重试");
    } finally {
      clearTimeout(coldTimer);
      setColdStartHint(false);
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute top-4 right-4 z-20 flex items-center gap-1 text-[11px]">
        {(["zh", "en"] as const).map((lang) => (
          <button
            key={lang}
            type="button"
            onClick={() => setLanguage(lang)}
            className={`px-2 py-1 rounded-lg border transition-colors ${
              language === lang
                ? "bg-[#2563EB] border-[#2563EB] text-white"
                : "border-slate-700 text-slate-400 hover:text-slate-200"
            }`}
          >
            {lang === "zh" ? "中文" : "EN"}
          </button>
        ))}
      </div>

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-800/90 bg-[#111827]/90 backdrop-blur-md p-7 shadow-2xl space-y-5 animate-fade-in-up">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#2563EB]/15 text-blue-400 border border-blue-500/20 flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">注册 NexusRAG 账号</h1>
            <p className="text-xs text-slate-400">创建账号后即可使用知识库问答与 Agent 能力</p>
          </div>
        </div>

        {form.inviteCode.trim() && (
          <div className="p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 text-[11px] text-blue-300">
            已填入邀请码，提交后将校验；校验通过即加入对应团队。
          </div>
        )}

        <form onSubmit={handleSubmit} method="post" className="space-y-3" noValidate>
          <div className="space-y-1">
            <label htmlFor="reg-username" className="text-xs font-medium text-slate-300">用户名</label>
            <input
              id="reg-username"
              name="username"
              autoComplete="username"
              value={form.username}
              onBlur={() => setTouched((t) => ({ ...t, username: true }))}
              onChange={(e) => {
                setForm({ ...form, username: e.target.value });
                if (error) setError("");
              }}
              placeholder="2-32 个字符（中英文、数字、_ . -）"
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                usernameInvalid ? "border-[#DC2626] focus:border-[#DC2626]" : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {usernameErrorMsg && <p className="text-[11px] text-red-400">{usernameErrorMsg}</p>}
          </div>

          <div className="space-y-1">
            <label htmlFor="reg-email" className="text-xs font-medium text-slate-300">邮箱（可选，用于找回密码）</label>
            <input
              id="reg-email"
              name="email"
              type="email"
              autoComplete="email"
              value={form.email}
              maxLength={128}
              onBlur={() => setTouched((t) => ({ ...t, email: true }))}
              onChange={(e) => {
                setForm({ ...form, email: e.target.value });
                if (error) setError("");
              }}
              placeholder="name@company.com"
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                emailInvalid ? "border-[#DC2626] focus:border-[#DC2626]" : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {emailInvalid && <p className="text-[11px] text-red-400">邮箱格式不正确或超过 128 个字符</p>}
          </div>

          <div className="space-y-1">
            <label htmlFor="reg-password" className="text-xs font-medium text-slate-300">密码</label>
            <input
              id="reg-password"
              name="password"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              onChange={(e) => {
                setForm({ ...form, password: e.target.value });
                if (error) setError("");
              }}
              placeholder="至少 6 位，包含字母和数字"
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                passwordEmpty || passwordError ? "border-[#DC2626] focus:border-[#DC2626]" : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {(passwordEmpty || passwordError) && (
              <p className="text-[11px] text-red-400">{passwordError ?? PASSWORD_RULE_MESSAGE}</p>
            )}
            {form.password.length > 0 && (
              <div className="flex items-center gap-2">
                <div className="flex-1 h-1 rounded-full bg-slate-700/50 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      strengthLabel(form.password) === "弱"
                        ? "bg-[#DC2626]"
                        : strengthLabel(form.password) === "中"
                        ? "bg-[#D97706]"
                        : "bg-[#059669]"
                    }`}
                    style={{ width: `${Math.min(100, form.password.length * 8)}%` }}
                  />
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">强度：{strengthLabel(form.password)}</span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="reg-confirm" className="text-xs font-medium text-slate-300">确认密码</label>
            <input
              id="reg-confirm"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={form.confirmPassword}
              onBlur={() => setTouched((t) => ({ ...t, confirmPassword: true }))}
              onChange={(e) => {
                setForm({ ...form, confirmPassword: e.target.value });
                if (error) setError("");
              }}
              placeholder="再次输入密码"
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                confirmInvalid ? "border-[#DC2626] focus:border-[#DC2626]" : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {confirmInvalid && <p className="text-[11px] text-red-400">两次输入的密码不一致</p>}
          </div>

          <div className="space-y-1">
            <label htmlFor="reg-invite" className="text-xs font-medium text-slate-300">团队邀请码（可选）</label>
            <input
              id="reg-invite"
              name="inviteCode"
              value={form.inviteCode}
              onChange={(e) => setForm({ ...form, inviteCode: e.target.value })}
              placeholder="有邀请链接时会自动填入"
              className="w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border border-slate-700/80 focus:outline-none focus:border-[#2563EB]"
            />
            {!form.inviteCode.trim() && (
              <p className="text-[11px] text-slate-500 leading-relaxed">
                未填写邀请码时将为你创建独立的个人租户，你将成为该租户的所有者；如需加入已有团队，请填写团队邀请码。
              </p>
            )}
          </div>

          {coldStartHint && submitting && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 space-y-1.5">
              <p>正在唤醒后端服务（免费云实例休眠后首次唤醒约需 2–4 分钟），已等待 {elapsed} 秒，请勿关闭页面...</p>
              <div className="w-full h-1 rounded-full bg-amber-500/20 overflow-hidden">
                <div className="h-full w-1/3 rounded-full bg-amber-400 animate-indeterminate" />
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 4.1 注册同意条款：显式提示并链接到法律页对应小节 */}
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {language === "en" ? (
              <>
                By signing up, you agree to the{" "}
                <Link href="/legal#terms" target="_blank" rel="noopener noreferrer" className="text-[#2563EB] hover:underline">
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link href="/legal#privacy" target="_blank" rel="noopener noreferrer" className="text-[#2563EB] hover:underline">
                  Privacy Policy
                </Link>
                .
              </>
            ) : (
              <>
                注册即表示你已阅读并同意{" "}
                <Link href="/legal#terms" target="_blank" rel="noopener noreferrer" className="text-[#2563EB] hover:underline">
                  《服务条款》
                </Link>{" "}
                和{" "}
                <Link href="/legal#privacy" target="_blank" rel="noopener noreferrer" className="text-[#2563EB] hover:underline">
                  《隐私政策》
                </Link>
                。
              </>
            )}
          </p>

          <button
            type="submit"
            disabled={submitting || !mounted}
            className="w-full h-12 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-all active:scale-[0.99]"
          >
            {submitting ? `注册中...${elapsed > 0 ? ` 已等待 ${elapsed} 秒` : ""}` : "创建账号"}
          </button>

          <p className="text-[11px] text-slate-400 text-center">
            已有账号？{" "}
            <Link href="/login" className="text-[#2563EB] hover:underline">
              返回登录
            </Link>
          </p>
        </form>

        <p className="text-[10px] text-slate-500 flex items-start gap-1.5 leading-relaxed">
          <Sparkles className="w-3 h-3 mt-0.5 shrink-0" />
          密码要求：{PASSWORD_RULE_MESSAGE}
        </p>
      </div>
      <AutoTranslate />
    </div>
  );
}
