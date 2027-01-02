"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api";
import { passwordStrengthError, PASSWORD_RULE_MESSAGE } from "../../lib/validation";
import { AutoTranslate } from "../../components/AutoTranslate";
import { loadStoredLanguage, useWorkspaceStore } from "../../stores/useWorkspaceStore";
import type { Language } from "../../lib/i18n";

/** P1-07：双语文案（此前整页仅中文，英文模式下按钮与提示仍为中文） */
const COPY = {
  zh: {
    title: "设置新密码",
    done: "密码已重置成功，所有旧登录会话已失效。",
    backToLogin: "返回登录",
    checking: "正在验证重置链接...",
    confirmPlaceholder: "确认新密码",
    submitting: "提交中...",
    submit: "重置密码",
    retry: "重新发起找回",
    confirmMismatch: "两次输入的密码不一致",
    resetFailed: "重置失败，请重新发起找回",
    authFailed: "认证失败，请稍后重试",
    errors: {
      missing: "重置链接缺少 token，请重新发起找回",
      used: "重置链接已被使用，请重新发起找回",
      expired: "重置链接已过期（有效期 30 分钟），请重新发起找回",
      invalid: "重置链接无效，请重新发起找回",
    },
  },
  en: {
    title: "Set a new password",
    done: "Password reset successfully. All previous sessions have been signed out.",
    backToLogin: "Back to sign in",
    checking: "Validating the reset link...",
    confirmPlaceholder: "Confirm new password",
    submitting: "Submitting...",
    submit: "Reset password",
    retry: "Start recovery again",
    confirmMismatch: "Passwords do not match",
    resetFailed: "Reset failed, please start recovery again",
    authFailed: "Authentication failed, please retry later",
    errors: {
      missing: "Reset link is missing the token — start recovery again",
      used: "Reset link has already been used — start recovery again",
      expired: "Reset link expired (valid for 30 minutes) — start recovery again",
      invalid: "Reset link is invalid — start recovery again",
    },
  },
} as const;

export default function ResetPasswordPage() {
  const { language, setLanguage } = useWorkspaceStore();
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<{ next?: string; confirm?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [linkInvalid, setLinkInvalid] = useState(false);
  /** 水合完成前禁用提交：避免原生 GET 表单提交把新密码带进 URL（P2-13） */
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

  const c = COPY[language] ?? COPY.zh;
  const isEn = language === "en";

  function tokenErrorMessage(reason: string): string {
    switch (reason) {
      case "missing":
        return c.errors.missing;
      case "used":
        return c.errors.used;
      case "expired":
        return c.errors.expired;
      default:
        return c.errors.invalid;
    }
  }

  useEffect(() => {
    setMounted(true);
    const t = new URLSearchParams(window.location.search).get("token") || "";
    setToken(t);
    if (!t) {
      setLinkInvalid(true);
      setError(tokenErrorMessage("missing"));
      setChecking(false);
      return;
    }
    let cancelled = false;
    api
      .validateResetToken(t)
      .then((res) => {
        if (cancelled) return;
        if (!res.valid) {
          setLinkInvalid(true);
          setError(tokenErrorMessage(res.reason));
        }
      })
      .catch(() => {
        // 预校验网络失败不阻断提交：用户仍可点击重置，由后端做最终校验
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mounted) return;
    const nextErrors: { next?: string; confirm?: string } = {};
    const pwdErr = passwordStrengthError(newPassword);
    if (pwdErr) nextErrors.next = pwdErr;
    if (confirmPassword !== newPassword) nextErrors.confirm = c.confirmMismatch;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.resetPassword(token, newPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : c.resetFailed);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-4 relative">
      {/* P1-07：语言切换（与其他公开页一致） */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-1 text-[11px]">
        {(["zh", "en"] as Language[]).map((lang) => (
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
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111827]/90 p-7 space-y-4 shadow-2xl">
        <h1 className="text-lg font-semibold tracking-tight">{c.title}</h1>
        {done ? (
          <div className="space-y-4">
            <p className="text-xs text-emerald-400">{c.done}</p>
            <Link
              href="/login"
              className="inline-block px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium"
            >
              {c.backToLogin}
            </Link>
          </div>
        ) : checking ? (
          <p className="text-xs text-slate-400 py-4" aria-busy="true">
            {c.checking}
          </p>
        ) : linkInvalid ? (
          <div className="space-y-4">
            <p className="text-xs text-red-400" role="alert">
              {error ?? c.errors.invalid}
            </p>
            <Link
              href="/forgot"
              className="inline-block px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium"
            >
              {c.retry}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} method="post" className="space-y-3" noValidate>
            <div className="space-y-1">
              <input
                type="password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (errors.next) setErrors((prev) => ({ ...prev, next: undefined }));
                }}
                placeholder={PASSWORD_RULE_MESSAGE} maxLength={128}
                autoComplete="new-password"
                className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border focus:outline-none ${
                  errors.next ? "border-red-500" : "border-slate-700/80 focus:border-[#2563EB]"
                }`}
              />
              {errors.next && <p className="text-[11px] text-red-400">{errors.next}</p>}
            </div>
            <div className="space-y-1">
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errors.confirm) setErrors((prev) => ({ ...prev, confirm: undefined }));
                }}
                placeholder={c.confirmPlaceholder}
                autoComplete="new-password"
                className={`w-full h-12 px-4 text-sm rounded-xl bg-[#090D16]/80 border focus:outline-none ${
                  errors.confirm ? "border-red-500" : "border-slate-700/80 focus:border-[#2563EB]"
                }`}
              />
              {errors.confirm && <p className="text-[11px] text-red-400">{errors.confirm}</p>}
            </div>
            {error && <p className="text-[11px] text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={submitting || !token || !mounted}
              className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
            >
              {submitting ? c.submitting : c.submit}
            </button>
            <Link href="/forgot" className="block text-center text-[11px] text-slate-400 hover:text-[#2563EB]">
              {c.retry}
            </Link>
          </form>
        )}
      </div>
      {/* EN 语言偏好下兜底翻译（覆盖 t() 字典未收录的动态错误提示） */}
      <AutoTranslate />
    </div>
  );
}
