import type { Metadata } from "next";
import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { AutoTranslate } from "../components/AutoTranslate";

export const metadata: Metadata = {
  title: "404 — 页面未找到 | NexusRAG",
};

export default function NotFound() {
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-xl border border-zinc-800 bg-zinc-900/70 p-6 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-full bg-zinc-800 text-zinc-300 flex items-center justify-center">
          <FileQuestion className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-semibold">404 — 页面未找到</h2>
        <p className="text-sm text-zinc-400">
          您访问的页面不存在或已被移除，可返回首页或登录后继续使用。
        </p>
        <div className="flex items-center justify-center gap-3 flex-wrap">
          <Link
            href="/"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-sm font-medium hover:bg-zinc-200 transition-colors"
          >
            返回首页
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg border border-zinc-700 text-zinc-300 text-sm font-medium hover:border-zinc-500 hover:text-zinc-100 transition-colors"
          >
            登录 / 注册
          </Link>
          <Link
            href="/help"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg border border-zinc-700 text-zinc-300 text-sm font-medium hover:border-zinc-500 hover:text-zinc-100 transition-colors"
          >
            帮助文档
          </Link>
        </div>
      </div>
      <AutoTranslate />
    </div>
  );
}
