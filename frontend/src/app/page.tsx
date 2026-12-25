"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Bug,
  Database,
  FileSearch,
  Layers,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";

const CAPABILITIES = [
  {
    icon: Database,
    title: "多租户知识库",
    desc: "按租户隔离的知识库与文档管理，支持 md / txt / pdf / docx / csv / json 多格式解析与自动分块，大文件自动分段续传。",
  },
  {
    icon: FileSearch,
    title: "混合检索",
    desc: "向量 + 全文混合检索，支持外接语义重排模型；内置相关性阈值，未命中时不会硬塞无关引用。",
  },
  {
    icon: MessageSquare,
    title: "带引用的问答",
    desc: "SSE 流式输出，回答中的 [n] 角标可点击溯源到原始分块，支持多轮上下文与历史会话。",
  },
  {
    icon: Wrench,
    title: "Tool Calling",
    desc: "内置时间、知识库统计工具，并支持注册外部 MCP 工具，按租户隔离、可试运行与启停。",
  },
  {
    icon: Bug,
    title: "检索调试与评测",
    desc: "单点检索可视化得分，阈值与混合权重可调；支持相关性标注、Precision@K 与 MRR 沉淀。",
  },
  {
    icon: ShieldCheck,
    title: "权限与开放能力",
    desc: "JWT / httpOnly Cookie 双通道鉴权，管理员控制台与开放 API Key，支持第三方以 X-API-Key 接入。",
  },
];

const STEPS = [
  { step: "01", title: "创建知识库", desc: "按业务域建立独立知识库，配置分块大小与重叠。" },
  { step: "02", title: "上传文档", desc: "上传后自动解析、分块并构建向量索引，进度实时可见。" },
  { step: "03", title: "检索调试", desc: "用真实问题验证召回效果，调阈值与权重并沉淀评测。" },
  { step: "04", title: "接入使用", desc: "在问答工作台使用，或通过开放 API Key 集成到业务系统。" },
];

export default function HomePage() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("nexusrag_token");
    const cookieMode = localStorage.getItem("nexusrag_auth_mode") === "cookie";
    const user = localStorage.getItem("nexusrag_user");
    if (user && (token || cookieMode)) {
      router.replace("/chat");
      return;
    }
    setCheckingSession(false);
  }, [router]);

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#090D16] text-slate-400 flex items-center justify-center text-sm">
        正在加载...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 relative overflow-hidden">
      {/* 背景网格与光晕 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 80% 50% at 50% -10%, rgba(37,99,235,0.22), transparent), linear-gradient(to right, rgba(148,163,184,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.05) 1px, transparent 1px)",
          backgroundSize: "100% 100%, 40px 40px, 40px 40px",
        }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 h-96 w-[40rem] rounded-full bg-blue-600/15 blur-[140px]" />

      <div className="relative z-10">
        {/* 顶部导航 */}
        <header className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#2563EB]/15 text-blue-400 border border-blue-500/20 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <span className="font-semibold tracking-tight">NexusRAG</span>
          </div>
          <nav className="hidden sm:flex items-center gap-6 text-xs text-slate-400">
            <a href="#capabilities" className="hover:text-slate-100 transition-colors">平台能力</a>
            <a href="#workflow" className="hover:text-slate-100 transition-colors">使用流程</a>
            <Link href="/help" className="hover:text-slate-100 transition-colors">帮助文档</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="px-3.5 py-2 rounded-xl border border-slate-700/80 text-xs text-slate-300 hover:bg-slate-800/60 transition-colors"
            >
              登录
            </Link>
            <Link
              href="/register"
              className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              免费注册
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </header>

        {/* Hero */}
        <section className="max-w-4xl mx-auto px-5 pt-16 pb-14 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/25 bg-blue-500/10 text-[11px] text-blue-300">
            <Layers className="w-3.5 h-3.5" />
            企业级多租户 RAG 知识库问答平台
          </div>
          <h1 className="mt-5 text-3xl sm:text-5xl font-bold tracking-tight leading-tight">
            <span className="inline-block whitespace-nowrap">让企业知识</span>
            <span className="bg-gradient-to-r from-blue-400 to-sky-300 bg-clip-text text-transparent"><span className="inline-block whitespace-nowrap"> 可检索、</span><span className="inline-block whitespace-nowrap">可追溯、</span><span className="inline-block whitespace-nowrap">可评测</span></span>
          </h1>
          <p className="mt-5 text-sm sm:text-base text-slate-400 max-w-2xl mx-auto leading-relaxed">
            从文档解析、混合检索到带引用的流式问答，NexusRAG 提供一条可验证的 RAG 全链路，
            并开放检索调试、评测沉淀与 API 接入能力。
          </p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/register"
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              免费注册并进入控制台
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/help"
              className="w-full sm:w-auto px-6 py-3 rounded-xl border border-slate-700/80 text-slate-300 hover:bg-slate-800/60 text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              查看帮助文档
            </Link>
          </div>
          <p className="mt-4 text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            <Lock className="w-3 h-3" />
            数据按租户隔离，仅用于本租户检索，不用于模型训练
          </p>
        </section>

        {/* 能力矩阵 */}
        <section id="capabilities" className="max-w-6xl mx-auto px-5 pb-16">
          <div className="text-center mb-8">
            <h2 className="text-xl font-semibold">平台能力</h2>
            <p className="mt-2 text-xs text-slate-400">覆盖知识入库、检索、问答与运维的完整链路</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {CAPABILITIES.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="p-5 rounded-2xl border border-slate-800/80 bg-[#111827]/70 hover:border-blue-500/40 transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-[#2563EB]/12 text-blue-400 flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="mt-3.5 text-sm font-semibold">{title}</h3>
                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 使用流程 */}
        <section id="workflow" className="max-w-6xl mx-auto px-5 pb-16">
          <div className="text-center mb-8">
            <h2 className="text-xl font-semibold">四步跑通业务链路</h2>
            <p className="mt-2 text-xs text-slate-400">从空知识库到可被业务系统调用的问答服务</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {STEPS.map(({ step, title, desc }) => (
              <div key={step} className="p-5 rounded-2xl border border-slate-800/80 bg-[#111827]/50">
                <div className="text-[11px] font-mono text-blue-400">{step}</div>
                <h3 className="mt-2 text-sm font-semibold">{title}</h3>
                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 架构说明 */}
        <section className="max-w-6xl mx-auto px-5 pb-16">
          <div className="p-6 sm:p-8 rounded-2xl border border-slate-800/80 bg-gradient-to-br from-[#111827] to-[#0B1220]">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
              <div>
                <div className="font-semibold text-slate-200">统一接入层</div>
                <p className="mt-2 text-slate-400 leading-relaxed">
                  JWT / httpOnly Cookie 双通道鉴权，开放 API Key 支持第三方以 X-API-Key 调用，兼容浏览器与系统集成。
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">检索与生成层</div>
                <p className="mt-2 text-slate-400 leading-relaxed">
                  向量检索与全文检索融合、相关性阈值过滤、可选外部重排；Agent 工具调用支持内置工具与租户自注册 MCP 工具。
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">数据与观测层</div>
                <p className="mt-2 text-slate-400 leading-relaxed">
                  租户级数据隔离、RAG Traces 记录链路耗时与 Token，检索评测沉淀 Precision@K / MRR，支撑持续调优。
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 底部 CTA + 页脚 */}
        <footer className="border-t border-slate-800/80">
          <div className="max-w-6xl mx-auto px-5 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-[11px] text-slate-500 space-y-1 text-center sm:text-left">
              <div>© 2026 NexusRAG · 企业级知识库问答工作台</div>
              <div>数据按租户隔离，仅用于本租户检索，不用于模型训练</div>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-400">
              <Link href="/help" className="hover:text-slate-200 transition-colors">帮助文档</Link>
              <Link href="/legal#privacy" className="hover:text-slate-200 transition-colors">隐私政策</Link>
              <Link href="/legal#terms" className="hover:text-slate-200 transition-colors">服务条款</Link>
              <Link href="/login" className="hover:text-slate-200 transition-colors">登录</Link>
              <Link href="/register" className="hover:text-slate-200 transition-colors">注册</Link>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
