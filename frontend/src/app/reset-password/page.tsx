"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api";
import { passwordStrengthError, PASSWORD_RULE_MESSAGE } from "../../lib/validation";
import { AutoTranslate } from "../../components/AutoTranslate";

function tokenErrorMessage(reason: string): string {
  switch (reason) {
    case "missing":
      return "重置链接缺少 token，请重新发起找回";
    case "used":
      return "重置链接已被使用，请重新发起找回";
    case "expired":
      return "重置链接已过期（有效期 30 分钟），请重新发起找回";
    default:
      return "重置链接无效，请重新发起找回";
  }
}

export default function ResetPasswordPage() {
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
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mounted) return;
    const nextErrors: { next?: string; confirm?: string } = {};
    const pwdErr = passwordStrengthError(newPassword);
    if (pwdErr) nextErrors.next = pwdErr;
    if (confirmPassword !== newPassword) nextErrors.confirm = "两次输入的密码不一致";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.resetPassword(token, newPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重置失败，请重新发起找回");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111827]/90 p-7 space-y-4 shadow-2xl">
        <h1 className="text-lg font-semibold tracking-tight">设置新密码</h1>
        {done ? (
          <div className="space-y-4">
            <p className="text-xs text-emerald-400">密码已重置成功，所有旧登录会话已失效。</p>
            <Link
              href="/login"
              className="inline-block px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium"
            >
              返回登录
            </Link>
          </div>
        ) : checking ? (
          <p className="text-xs text-slate-400 py-4" aria-busy="true">
            正在验证重置链接...
          </p>
        ) : linkInvalid ? (
          <div className="space-y-4">
            <p className="text-xs text-red-400" role="alert">
              {error ?? "重置链接无效，请重新发起找回"}
            </p>
            <Link
              href="/forgot"
              className="inline-block px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium"
            >
              重新发起找回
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
                placeholder="确认新密码"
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
              {submitting ? "提交中..." : "重置密码"}
            </button>
            <Link href="/forgot" className="block text-center text-[11px] text-slate-400 hover:text-[#2563EB]">
              重新发起找回
            </Link>
          </form>
        )}
      </div>
      <AutoTranslate />
    </div>
  );
}
