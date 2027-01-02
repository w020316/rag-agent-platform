"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CircleHelp, Sparkles } from "lucide-react";
import { api, ApiError, probeBackendLive } from "../../lib/api";
import { AutoTranslate } from "../../components/AutoTranslate";
import { t } from "../../lib/i18n";
import { usernameError, passwordStrengthError, PASSWORD_RULE_MESSAGE } from "../../lib/validation";
import { useWorkspaceStore, loadStoredLanguage } from "../../stores/useWorkspaceStore";

export default function LoginPage() {
  const router = useRouter();
  const { setUsername, language, setLanguage } = useWorkspaceStore();
  const containerRef = useRef<HTMLDivElement>(null);

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authForm, setAuthForm] = useState({ username: "", password: "", confirmPassword: "", email: "" });
  const [redirectTo, setRedirectTo] = useState("/chat");
  /** P2-08：是否携带 redirect 参数进入（含 /chat），用于统一展示「登录成功后将返回原页面」提示 */
  const [hasRedirectParam, setHasRedirectParam] = useState(false);
  const [authError, setAuthErrorState] = useState("");
  /** 校验类错误点「重试」无意义，仅服务端错误显示重试按钮（中等 #8） */
  const [authErrorIsServer, setAuthErrorIsServer] = useState(false);
  const [touched, setTouched] = useState({ username: false, password: false, confirmPassword: false, email: false });
  const [submitting, setSubmitting] = useState(false);
  /** 水合完成前禁用提交：避免原生 GET 表单提交把账号密码带进 URL（P2-13） */
  const [mounted, setMounted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [coldStartHint, setColdStartHint] = useState(false);
  /** 团队邀请码（通过邀请链接进入时自动切到注册并携带） */
  const [inviteCode, setInviteCode] = useState("");
  /** 会话过期后再跳转登录页时展示明确提示，避免静默跳转 */
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  useEffect(() => {
    setMounted(true);
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (invite) {
      setInviteCode(invite);
      setAuthMode("register");
    }
    if (params.get("mode") === "register") {
      setAuthMode("register");
    }
    setExpiredNotice(params.get("expired") === "1");
    const redirect = params.get("redirect");
    if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
      setRedirectTo(redirect);
      setHasRedirectParam(true);
    }
  }, []);

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

  useEffect(() => {
    if (!submitting) {
      setElapsed(0);
      return;
    }
    const timer = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [submitting]);

  useEffect(() => {
    const token = localStorage.getItem("nexusrag_token");
    const mode = localStorage.getItem("nexusrag_auth_mode");
    const user = localStorage.getItem("nexusrag_user");
    if (user && (token || mode === "cookie")) {
      setUsername(user);
      const paramRedirect = new URLSearchParams(window.location.search).get("redirect");
      const target =
        paramRedirect && paramRedirect.startsWith("/") && !paramRedirect.startsWith("//")
          ? paramRedirect
          : redirectTo;
      router.replace(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, setUsername]);

  const emailValue = authForm.email.trim();
  const emailInvalid =
    touched.email &&
    emailValue.length > 0 &&
    (emailValue.length > 128 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailValue));

  // 注册模式按后端白名单校验用户名；登录模式保留旧的宽度校验以兼容历史账号
  const usernameErrorMsg =
    touched.username && authMode === "register"
      ? usernameError(authForm.username)
      : touched.username && authForm.username.trim().length < 2
      ? "用户名至少需要 2 个字符"
      : null;
  const usernameInvalid = !!usernameErrorMsg;
  const passwordInvalid = touched.password && authForm.password.length === 0;
  const registerPasswordError =
    authMode === "register" && touched.password && authForm.password.length > 0
      ? passwordStrengthError(authForm.password)
      : null;
  const confirmInvalid =
    authMode === "register" &&
    touched.confirmPassword &&
    authForm.confirmPassword !== authForm.password;

  const cancelWakeRef = useRef(false);
  const [wakingUp, setWakingUp] = useState(false);

  function passwordStrengthLabel(pwd: string): { label: string; color: string } {
    let score = 0;
    if (pwd.length >= 6) score++;
    if (pwd.length >= 10) score++;
    if (/[a-zA-Z]/.test(pwd) && /\d/.test(pwd)) score++;
    if (/[A-Z]/.test(pwd) && /[^a-zA-Z0-9]/.test(pwd)) score++;
    if (score <= 1) return { label: "弱", color: "bg-[#DC2626]" };
    if (score === 2) return { label: "中", color: "bg-[#D97706]" };
    return { label: "强", color: "bg-[#059669]" };
  }

  function isWakeError(err: unknown): boolean {
    if (err instanceof ApiError) {
      if ([400, 401, 403, 409, 422, 423, 429].includes(err.status ?? 0)) return false;
      return true;
    }
    return false;
  }

  function sleepMs(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  async function submitWithWake(isRegister: boolean) {
    const attempt = () =>
      isRegister
        ? api.register(authForm.username.trim(), authForm.password, inviteCode || undefined, emailValue || undefined)
        : api.login(authForm.username.trim(), authForm.password);
    try {
      return await attempt();
    } catch (firstErr) {
      if (!isWakeError(firstErr)) throw firstErr;
      // 进入「服务器唤醒中」状态机：每 5 秒探测存活，最长 5 分钟，恢复后自动重新提交
      cancelWakeRef.current = false;
      setWakingUp(true);
      const deadline = Date.now() + 5 * 60 * 1000;
      let lastErr: unknown = firstErr;
      try {
        while (Date.now() < deadline && !cancelWakeRef.current) {
          await sleepMs(5000);
          if (cancelWakeRef.current) break;
          const alive = await probeBackendLive(8000);
          if (!alive) continue;
          try {
            return await attempt();
          } catch (retryErr) {
            lastErr = retryErr;
            if (!isWakeError(retryErr)) throw retryErr;
          }
        }
      } finally {
        setWakingUp(false);
      }
      if (cancelWakeRef.current) {
        throw new ApiError("已取消云端唤醒等待，请点击登录重试。");
      }
      throw new ApiError(
        "云端唤醒超过 5 分钟仍未完成，可能是云平台资源紧张。这不代表您的本地网络故障，可点击「继续唤醒并重试」或稍后再试。"
      );
    }
  }

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    if (!mounted) return;
    setTouched({ username: true, password: true, confirmPassword: true, email: true });
    // 字段级校验错误已在输入框下方就地展示，避免顶部错误条重复提示
    if (authMode === "login") {
      if (authForm.username.trim().length < 2 || authForm.password.length === 0) {
        setAuthError("", false);
        return;
      }
    }
    if (authMode === "register") {
      if (usernameError(authForm.username)) {
        setAuthError("", false);
        return;
      }
      const strengthErr = passwordStrengthError(authForm.password);
      if (strengthErr) {
        setAuthError("", false);
        return;
      }
      if (authForm.confirmPassword !== authForm.password) {
        setAuthError("", false);
        return;
      }
      if (emailValue && (emailValue.length > 128 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailValue))) {
        setAuthError("", false);
        return;
      }
    }

    setAuthError("", false);
    setSubmitting(true);
    setColdStartHint(false);
    cancelWakeRef.current = false;
    const coldTimer = setTimeout(() => setColdStartHint(true), 5000);
    try {
      const res = await submitWithWake(authMode === "register");
      // P0-02：用户已取消等待时丢弃迟到的成功响应，不再写入登录态
      if (cancelWakeRef.current) return;
      localStorage.setItem("nexusrag_user", res.username);
      setUsername(res.username);
      router.replace(redirectTo);
    } catch (err: unknown) {
      // 用户主动取消等待：不再展示迟到的报错信息（P0-02）
      if (cancelWakeRef.current) return;
      let message = err instanceof Error ? err.message : "认证失败，请稍后重试";
      // P2-9：登录失败时说明锁定与恢复方式，避免用户只看到剩余次数
      if (authMode === "login" && /还可尝试|锁定/.test(message)) {
        message += "；连续失败 5 次将临时锁定 15 分钟，锁定结束后自动解锁，也可联系管理员重置密码。";
      }
      setAuthError(message, true);
    } finally {
      clearTimeout(coldTimer);
      setColdStartHint(false);
      setSubmitting(false);
    }
  }

  /** 统一设置错误文案；isServerError 决定是否显示「重试」按钮 */
  function setAuthError(message: string, isServerError: boolean) {
    setAuthErrorState(message);
    setAuthErrorIsServer(isServerError);
  }

  /** B-7：切换登录/注册时统一清空全部字段，行为一致可预期 */
  function switchMode(mode: "login" | "register") {
    setAuthMode(mode);
    setAuthErrorState("");
    setAuthErrorIsServer(false);
    setAuthForm({ username: "", password: "", confirmPassword: "", email: "" });
    setTouched({ username: false, password: false, confirmPassword: false, email: false });
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty("--mouse-x", `${x}px`);
    el.style.setProperty("--mouse-y", `${y}px`);
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden"
      style={
        {
          "--mouse-x": "50%",
          "--mouse-y": "40%",
          backgroundImage:
            "radial-gradient(ellipse 80% 50% at 50% -10%, rgba(37,99,235,0.24), transparent), linear-gradient(to right, rgba(148,163,184,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.05) 1px, transparent 1px)",
          backgroundSize: "100% 100%, 36px 36px, 36px 36px",
        } as React.CSSProperties
      }
    >
      {/* Language switch */}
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

      {/* Interactive mouse-following spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          background:
            "radial-gradient(520px circle at var(--mouse-x) var(--mouse-y), rgba(59, 130, 246, 0.16), transparent 65%)",
        }}
      />
      {/* Ambient background lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full bg-blue-600/20 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-indigo-500/15 blur-[130px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-72 w-72 rounded-full bg-sky-500/10 blur-[100px]"
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-800/90 bg-[#111827]/90 backdrop-blur-md p-7 shadow-2xl space-y-6 animate-fade-in-up">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#2563EB]/15 text-blue-400 border border-blue-500/20 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">NexusRAG</h1>
            <p className="text-xs text-slate-400">
              企业级多租户知识库问答工作台
            </p>
          </div>
        </div>

        {expiredNotice && (
          <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>登录已过期，请重新登录后继续操作。</span>
          </div>
        )}
        {hasRedirectParam && (
          <div className="p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 text-[11px] text-blue-300">
            登录成功后将返回原页面：<code className="font-mono">{redirectTo}</code>
          </div>
        )}

        {/* Tab switch */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-[#0F172A] border border-slate-800">
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={`py-2 text-xs font-medium rounded-lg transition-colors ${
              authMode === "login"
                ? "bg-[#2563EB] text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t(language, "login.title")}
          </button>
          <button
            type="button"
            onClick={() => switchMode("register")}
            className={`py-2 text-xs font-medium rounded-lg transition-colors ${
              authMode === "register"
                ? "bg-[#2563EB] text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t(language, "login.register")}
          </button>
        </div>

        {authMode === "register" && inviteCode && (
          <div className="p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 text-[11px] text-blue-300">
            已填入邀请码 <code className="font-mono">{inviteCode}</code>，提交后将校验；校验通过即加入对应团队。
          </div>
        )}

        <form onSubmit={handleAuth} method="post" className="space-y-3.5" noValidate>
          <div className="space-y-1">
            <label htmlFor="auth-username" className="text-xs font-medium text-slate-300">
              {t(language, "login.username")}
            </label>            <input
              id="auth-username"
              name="username"
              required
              autoComplete="username"
              value={authForm.username}
              onBlur={() => setTouched((t) => ({ ...t, username: true }))}
              onChange={(e) => {
                setAuthForm({ ...authForm, username: e.target.value });
                if (authError) setAuthError("", false);
              }}
              placeholder={t(language, "login.usernamePlaceholder")}
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                usernameInvalid
                  ? "border-[#DC2626] focus:border-[#DC2626]"
                  : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {usernameInvalid && (
              <p className="text-[11px] text-red-400">{usernameErrorMsg}</p>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="text-xs font-medium text-slate-300">
              {t(language, "login.password")}
            </label>
            <input
              id="auth-password"
              name="password"
              required
              type="password"
              autoComplete={authMode === "login" ? "current-password" : "new-password"}
              value={authForm.password}
              onBlur={() => {
                setTouched((t) => ({ ...t, password: true }));
                setCapsLock(false);
              }}
              onKeyUp={(e) => {
                if (typeof e.getModifierState === "function") {
                  setCapsLock(e.getModifierState("CapsLock"));
                }
              }}
              onChange={(e) => {
                setAuthForm({ ...authForm, password: e.target.value });
                if (authError) setAuthError("", false);
              }}
              placeholder={authMode === "login" ? t(language, "login.passwordPlaceholder") : t(language, "login.registerPasswordPlaceholder")}
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                passwordInvalid || registerPasswordError
                  ? "border-[#DC2626] focus:border-[#DC2626]"
                  : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {(passwordInvalid || registerPasswordError) && (
              <p className="text-[11px] text-red-400">
                {registerPasswordError
                  ? registerPasswordError
                  : authMode === "register"
                  ? PASSWORD_RULE_MESSAGE
                  : "请输入密码"}
              </p>
            )}
            {capsLock && (
              <p className="text-[11px] text-amber-500">大写锁定已开启，请输入时注意大小写</p>
            )}
            {authMode === "register" && authForm.password.length > 0 && (
              <div className="flex items-center gap-2">
                <div className="flex-1 h-1 rounded-full bg-slate-700/50 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${passwordStrengthLabel(authForm.password).color}`}
                    style={{ width: `${Math.min(100, authForm.password.length * 8)}%` }}
                  />
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">
                  强度：{passwordStrengthLabel(authForm.password).label}
                </span>
              </div>
            )}
          </div>

          {authMode === "register" && (
            <div className="space-y-1">
              <label htmlFor="auth-email" className="text-xs font-medium text-slate-300">
                邮箱（可选，用于找回密码）
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                value={authForm.email}
                maxLength={128}
                onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                onChange={(e) => {
                  setAuthForm({ ...authForm, email: e.target.value });
                  if (authError) setAuthError("", false);
                }}
                placeholder="name@company.com"
                className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                  emailInvalid
                    ? "border-[#DC2626] focus:border-[#DC2626]"
                    : "border-slate-700/80 focus:border-[#2563EB]"
                }`}
              />
              {emailInvalid && (
                <p className="text-[11px] text-red-400">邮箱格式不正确或超过 128 个字符</p>
              )}
            </div>
          )}

          {/* C-3：注册模式确认密码 */}
          {authMode === "register" && (
            <div className="space-y-1">
              <label htmlFor="auth-confirm-password" className="text-xs font-medium text-slate-300">
                {t(language, "login.confirm")}
              </label>
              <input
                id="auth-confirm-password"
                name="confirmPassword"
                required
                type="password"
                autoComplete="new-password"
                value={authForm.confirmPassword}
                onBlur={() => setTouched((t) => ({ ...t, confirmPassword: true }))}
                onChange={(e) => {
                  setAuthForm({ ...authForm, confirmPassword: e.target.value });
                  if (authError) setAuthError("", false);
                }}
                placeholder={t(language, "login.confirmPlaceholder")}
                className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                  confirmInvalid
                    ? "border-[#DC2626] focus:border-[#DC2626]"
                    : "border-slate-700/80 focus:border-[#2563EB]"
                }`}
              />
              {confirmInvalid && (
                <p className="text-[11px] text-red-400">两次输入的密码不一致</p>
              )}
            </div>
          )}

          {coldStartHint && submitting && (
            <div role="status" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 space-y-1.5">
              <p>
                {language === "en"
                  ? `Waking the backend service (a free cloud instance takes about 2–4 minutes after sleeping); waited ${elapsed}s...`
                  : `正在唤醒后端服务（免费云实例休眠后首次唤醒约需 2–4 分钟），已等待 ${elapsed} 秒...`}
              </p>
              <p className="text-[11px] text-amber-300/80">
                {language === "en"
                  ? "After 75 seconds this switches to an auto-retry mode (cancel available); you may also cancel now."
                  : "等待 75 秒后将自动转入自动重试模式（可随时取消）；您也可以现在直接取消等待。"}
              </p>
              <div className="w-full h-1 rounded-full bg-amber-500/20 overflow-hidden">
                <div className="h-full w-1/3 rounded-full bg-amber-400 animate-indeterminate" />
              </div>
              <button
                type="button"
                onClick={() => { cancelWakeRef.current = true; setSubmitting(false); setColdStartHint(false); setWakingUp(false); }}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200 text-[11px]"
              >
                {language === "en" ? "Cancel waiting" : "取消等待"}
              </button>
            </div>
          )}

          {wakingUp && (
            <div role="status" className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-200 space-y-2">
              <p className="font-medium">{language === "en" ? "Cloud server is waking up, please wait" : "云端服务器正在唤醒，请稍候"} · 已等待 {elapsed} 秒</p>
              <p className="text-[11px] text-blue-300/90">
                {language === "en"
                  ? "The free cloud instance takes about 2–4 minutes to wake up after sleeping. Checking every 5 seconds; sign-in will resume automatically once ready. Please do not close this page."
                  : "免费云实例休眠后首次唤醒通常约需 2–4 分钟（极端接近 4 分钟），系统每 5 秒自动检测，恢复后将自动为您登录。请勿关闭或刷新页面。"}
              </p>
              <button
                type="button"
                onClick={() => { cancelWakeRef.current = true; setWakingUp(false); setSubmitting(false); setColdStartHint(false); }}
                className="px-2.5 py-1 rounded-lg bg-blue-500/20 text-blue-200 text-[11px]"
              >
                {language === "en" ? "Cancel waiting" : "取消等待"}
              </button>
            </div>
          )}

          {authError && (
            <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-red-400">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{authError}</span>
              </div>
              {authErrorIsServer && (
                <button
                  type="submit"
                  disabled={submitting || !mounted}
                  className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 font-medium shrink-0 transition-colors"
                >
                  重试
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !mounted}
            className="w-full h-12 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-all active:scale-[0.99]"
          >
            {submitting
              ? authMode === "login"
                ? `登录中...${elapsed > 0 ? ` 已等待 ${elapsed} 秒` : ""}`
                : `注册中...${elapsed > 0 ? ` 已等待 ${elapsed} 秒` : ""}`
              : authMode === "login"
              ? t(language, "login.submit")
              : t(language, "login.registerSubmit")}
          </button>

          {/* M-3 忘记密码 + C-2 登录限流说明 */}
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            {authMode === "login" ? (
              <>
                <Link
                  href="/forgot"
                  className="text-slate-400 hover:text-[#2563EB] transition-colors underline-offset-2 hover:underline"
                >
                  {t(language, "login.forgot")}
                </Link>
                <Link
                  href="/help"
                  className="inline-flex items-center gap-1 text-slate-400 hover:text-[#2563EB] transition-colors"
                >
                  <CircleHelp className="w-3.5 h-3.5" />
                  {t(language, "login.help")}
                </Link>
              </>
            ) : (
              <span className="w-full text-center">
                密码要求：{PASSWORD_RULE_MESSAGE}
              </span>
            )}
          </div>
          {authMode === "login" && (
            <p className="text-[10px] text-slate-500 text-center">
              安全提示：连续登录失败 5 次将临时锁定 15 分钟，锁定结束后可自动重试；忘记密码可通过「忘记密码」尝试邮件找回，或联系团队所有者/管理员在「团队成员」页（团队概况与管理入口）为你重置。
            </p>
          )}
        </form>
      </div>
      {/* EN 语言偏好下兜底翻译（覆盖 t() 字典未收录的错误提示等） */}
      <AutoTranslate />
    </div>
  );
}
