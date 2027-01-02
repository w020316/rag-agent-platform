import type { Metadata } from "next";
import "./globals.css";
import { TitleSync } from "../components/TitleSync";

export const metadata: Metadata = {
  title: "NexusRAG — 企业级智能知识库与 Agent 问答平台",
  description: "基于 Spring AI + pgvector 混合检索与 Tool Calling 的零成本企业级 RAG 平台",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="antialiased bg-[var(--surface-canvas)] text-[var(--text-primary)] min-h-screen">
        {/* P2-09：客户端按语言偏好同步 document.title（静态导出下 metadata.title 固定为中文） */}
        <TitleSync />
        {children}
      </body>
    </html>
  );
}
