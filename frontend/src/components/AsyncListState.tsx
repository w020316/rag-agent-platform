"use client";

import React from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

export interface AsyncListStateProps {
  loading?: boolean;
  error?: string | null;
  hasData: boolean;
  isEmpty: boolean;
  onRetry?: () => void;
  emptyNode?: React.ReactNode;
  loadingNode?: React.ReactNode;
  children: React.ReactNode;
  compact?: boolean;
}

export function AsyncListState({
  loading = false,
  error = null,
  hasData,
  isEmpty,
  onRetry,
  emptyNode,
  loadingNode,
  children,
  compact = false,
}: AsyncListStateProps) {
  const pad = compact ? "py-4" : "py-8";

  if (loading && !hasData) {
    return (
      <>
        {loadingNode ?? (
          <div role="status" className={`flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400 ${pad}`}>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>加载中…</span>
          </div>
        )}
      </>
    );
  }

  if (error && !hasData) {
    return (
      <div role="alert" className={`flex flex-wrap items-center justify-center gap-3 text-xs text-rose-600 dark:text-rose-400 ${pad}`}>
        <span className="inline-flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>加载失败：{error}</span>
        </span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-500 disabled:opacity-50"
          >
            重试
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      {error && hasData && (
        <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
          <span>刷新失败，当前显示上次成功加载的数据（{error}）</span>
          {onRetry && (
            <button type="button" onClick={onRetry} disabled={loading} className="px-2 py-0.5 rounded-md bg-amber-600 text-white disabled:opacity-50">
              重试
            </button>
          )}
        </div>
      )}
      {isEmpty ? (error ? null : emptyNode ?? null) : children}
    </>
  );
}
