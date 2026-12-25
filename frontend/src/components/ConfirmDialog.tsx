"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

/**
 * 自定义确认对话框（B-12）：替代浏览器原生 confirm()，风格与应用一致。
 * danger 模式红色强调；requireText 传入时需输入指定文本（如知识库名称）才能确认。
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  danger = false,
  requireText,
  busy = false,
  busyLabel = "处理中...",
  confirmDisabled = false,
  children,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** 需要用户输入该文本才可确认（高危操作二次确认） */
  requireText?: string;
  /** 异步确认处理中：禁用按钮并显示处理文案 */
  busy?: boolean;
  busyLabel?: string;
  confirmDisabled?: boolean;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { darkMode } = useWorkspaceStore();
  const [inputValue, setInputValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setInputValue("");
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  if (!open) return null;

  const textMatched = !requireText || inputValue.trim() === requireText;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
      onClick={busy ? undefined : onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm rounded-2xl border p-5 space-y-3 shadow-2xl animate-fade-in-up ${
          darkMode
            ? "bg-[#111827] border-slate-800 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        <div className="flex items-start gap-2.5">
          {danger && (
            <div className="w-8 h-8 rounded-lg bg-[#DC2626]/15 text-[#DC2626] flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">{title}</h3>
            {description && (
              <p className={`text-xs mt-1 leading-relaxed ${darkMode ? "text-slate-400" : "text-slate-500"}`}>
                {description}
              </p>
            )}
          </div>
        </div>

        {requireText && (
          <div className="space-y-1">
            <input
              ref={inputRef}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && textMatched && !busy && !confirmDisabled) onConfirm();
              }}
              disabled={busy}
              placeholder={`输入「${requireText}」以确认`}
              className={`w-full h-10 px-3 text-sm rounded-xl bg-transparent border transition-colors focus:outline-none ${
                inputValue && !textMatched
                  ? "border-[#DC2626]"
                  : darkMode
                  ? "border-slate-700 focus:border-[#2563EB]"
                  : "border-slate-300 focus:border-[#2563EB]"
              }`}
            />
            {inputValue && !textMatched && (
              <p className="text-[11px] text-[#DC2626]">输入内容与「{requireText}」不一致</p>
            )}
          </div>
        )}

        {children}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={`px-3.5 py-1.5 text-xs rounded-lg border transition-colors disabled:opacity-40 ${
              darkMode
                ? "border-slate-700 hover:bg-slate-500/10"
                : "border-slate-300 hover:bg-slate-500/5"
            }`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!textMatched || busy || confirmDisabled}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg text-white transition-colors disabled:opacity-40 ${
              danger ? "bg-[#DC2626] hover:bg-red-500" : "bg-[#2563EB] hover:bg-blue-500"
            }`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
