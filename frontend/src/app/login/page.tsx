"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Sparkles } from "lucide-react";
import { api } from "../../lib/api";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

export default function LoginPage() {
  const router = useRouter();
  const { setUsername } = useWorkspaceStore();
  const containerRef = useRef<HTMLDivElement>(null);

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authForm, setAuthForm] = useState({ username: "", password: "" });
  const [authError, setAuthError] = useState("");
  const [touched, setTouched] = useState({ username: false, password: false });
  const [submitting, setSubmitting] = useState(false);
  const [coldStartHint, setColdStartHint] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("nexusrag_token");
    const user = localStorage.getItem("nexusrag_user");
    if (token && user) {
      setUsername(user);
      router.replace("/chat");
    }
  }, [router, setUsername]);

  const usernameInvalid = touched.username && authForm.username.trim().length < 2;
  const passwordInvalid = touched.password && authForm.password.length < 4;

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setTouched({ username: true, password: true });
    if (authForm.username.trim().length < 2 || authForm.password.length < 4) {
      setAuthError("请输入至少 2 位用户名和 4 位密码");
      return;
    }

    setAuthError("");
    setSubmitting(true);
    setColdStartHint(false);
    const coldTimer = setTimeout(() => setColdStartHint(true), 3000);
    try {
      const res =
        authMode === "login"
          ? await api.login(authForm.username.trim(), authForm.password)
          : await api.register(authForm.username.trim(), authForm.password);
      localStorage.setItem("nexusrag_token", res.token);
      localStorage.setItem("nexusrag_user", res.username);
      setUsername(res.username);
      router.replace("/chat");
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "认证失败，请稍后重试");
    } finally {
      clearTimeout(coldTimer);
      setColdStartHint(false);
      setSubmitting(false);
    }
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

        {/* Tab switch */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-[#0F172A] border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setAuthMode("login");
              setAuthError("");
              // L-7：切换模式时清空密码与校验状态，避免残留上一次输入造成歧义
              setAuthForm((f) => ({ ...f, password: "" }));
              setTouched({ username: false, password: false });
            }}
            className={`py-2 text-xs font-medium rounded-lg transition-colors ${
              authMode === "login"
                ? "bg-[#2563EB] text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            登录
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode("register");
              setAuthError("");
              setAuthForm((f) => ({ ...f, password: "" }));
              setTouched({ username: false, password: false });
            }}
            className={`py-2 text-xs font-medium rounded-lg transition-colors ${
              authMode === "register"
                ? "bg-[#2563EB] text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            注册
          </button>
        </div>

        <form onSubmit={handleAuth} className="space-y-3.5" noValidate>
          <div className="space-y-1">
            <label htmlFor="auth-username" className="text-xs font-medium text-slate-300">
              用户名
            </label>
            <input
              id="auth-username"
              name="username"
              required
              autoComplete="username"
              value={authForm.username}
              onBlur={() => setTouched((t) => ({ ...t, username: true }))}
              onChange={(e) => {
                setAuthForm({ ...authForm, username: e.target.value });
                if (authError) setAuthError("");
              }}
              placeholder="输入用户名（至少 2 个字符）"
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                usernameInvalid
                  ? "border-[#DC2626] focus:border-[#DC2626]"
                  : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {usernameInvalid && (
              <p className="text-[11px] text-red-400">用户名至少需要 2 个字符</p>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="text-xs font-medium text-slate-300">
              密码
            </label>
            <input
              id="auth-password"
              name="password"
              required
              type="password"
              autoComplete={authMode === "login" ? "current-password" : "new-password"}
              value={authForm.password}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              onChange={(e) => {
                setAuthForm({ ...authForm, password: e.target.value });
                if (authError) setAuthError("");
              }}
              placeholder="输入密码（至少 4 位）"
              className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border transition-colors focus:outline-none ${
                passwordInvalid
                  ? "border-[#DC2626] focus:border-[#DC2626]"
                  : "border-slate-700/80 focus:border-[#2563EB]"
              }`}
            />
            {passwordInvalid && (
              <p className="text-[11px] text-red-400">密码至少需要 4 位</p>
            )}
          </div>

          {coldStartHint && submitting && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 space-y-1.5">
              <p>正在唤醒后端服务（首次冷启动约需 30–60 秒），请稍候...</p>
              <div className="w-full h-1 rounded-full bg-amber-500/20 overflow-hidden">
                <div className="h-full w-1/3 rounded-full bg-amber-400 animate-indeterminate" />
              </div>
            </div>
          )}

          {authError && (
            <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-red-400">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{authError}</span>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 font-medium shrink-0 transition-colors"
              >
                重试
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-all active:scale-[0.99]"
          >
            {submitting
              ? "处理中..."
              : authMode === "login"
              ? "登录工作台"
              : "注册并进入"}
          </button>
        </form>
      </div>
    </div>
  );
}
