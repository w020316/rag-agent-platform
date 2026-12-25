"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { subscribeRateLimitNotice, type RateLimitNoticeState } from "../lib/rateLimitNotice";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

export function RateLimitBanner() {
  const language = useWorkspaceStore((s) => s.language);
  const [notice, setNotice] = useState<RateLimitNoticeState | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => subscribeRateLimitNotice(setNotice), []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [notice]);

  useEffect(() => {
    if (!notice) return;
    const delay = Math.max(0, notice.until + 1000 - Date.now());
    const timer = window.setTimeout(() => setNotice(null), delay);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  const remainingSec = Math.max(0, Math.ceil((notice.until - Date.now()) / 1000));
  const text = notice.autoRetry
    ? language === "en"
      ? `Requests are frequent; automatically backing off and retrying (about ${remainingSec}s left)...`
      : `请求较频繁，正在自动退避重试（剩余约 ${remainingSec} 秒）…`
    : language === "en"
      ? `Requests are frequent; please retry in ${remainingSec}s.`
      : `请求较频繁，请在 ${remainingSec} 秒后重试`;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 z-[70] flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-100 shadow-lg"
    >
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span>{text}</span>
    </div>
  );
}
