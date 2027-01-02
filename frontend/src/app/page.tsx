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
import { loadStoredLanguage, useWorkspaceStore } from "../stores/useWorkspaceStore";
import type { Language } from "../lib/i18n";

const CAPABILITIES = [
  {
    icon: Database,
    zh: {
      title: "多租户知识库",
      desc: "按租户隔离的知识库与文档管理，支持 md / txt / pdf / docx / csv / json 多格式解析与自动分块，大文件自动分段续传。",
    },
    en: {
      title: "Multi-tenant knowledge bases",
      desc: "Tenant-isolated knowledge bases and documents. Parses md / txt / pdf / docx / csv / json with automatic chunking and resumable large-file uploads.",
    },
  },
  {
    icon: FileSearch,
    zh: {
      title: "混合检索",
      desc: "向量 + 全文两路混合检索，并对短编号/型号做完整词边界精确召回；支持外接语义重排模型，未配置时使用词法重叠兜底（非神经语义重排）。",
    },
    en: {
      title: "Hybrid retrieval",
      desc: "Two-way vector + full-text retrieval with exact word-boundary recall for short codes/models. Supports external semantic rerankers; without one it falls back to lexical overlap (not neural reranking).",
    },
  },
  {
    icon: MessageSquare,
    zh: {
      title: "带引用的问答",
      desc: "SSE 流式输出，回答中的 [n] 角标可点击溯源到分块并查看完整原文，支持多轮上下文、历史会话与 PDF / Markdown / JSON 导出。",
    },
    en: {
      title: "Cited answers",
      desc: "SSE streaming with clickable [n] citations that trace to chunks and the full source document. Supports multi-turn context, history and PDF / Markdown / JSON export.",
    },
  },
  {
    icon: Wrench,
    zh: {
      title: "Tool Calling",
      desc: "内置时间、知识库统计工具，并支持注册外部 MCP 工具：单端点包装、Streamable HTTP / SSE 自动发现与批量导入、参数 Schema、按租户隔离与启停。",
    },
    en: {
      title: "Tool calling",
      desc: "Built-in time and KB-stat tools plus external MCP tools: single-endpoint wrapper, Streamable HTTP / SSE discovery and bulk import, input schemas, tenant isolation and enable/disable.",
    },
  },
  {
    icon: Bug,
    zh: {
      title: "检索调试与评测",
      desc: "单点检索可视化得分，阈值与混合权重可调；支持相关性标注、Precision@K / MRR 沉淀、批次对比与趋势图。",
    },
    en: {
      title: "Retrieval debug & evaluation",
      desc: "Per-chunk scoring, tunable thresholds and hybrid weights, relevance annotation, Precision@K / MRR evaluation, batch comparison and trend charts.",
    },
  },
  {
    icon: ShieldCheck,
    zh: {
      title: "权限与开放能力",
      desc: "JWT / httpOnly Cookie 双通道鉴权，管理员控制台与开放 API Key（kb:read / kb:search / chat:stream 最小权限与月度配额）。",
    },
    en: {
      title: "Security & open API",
      desc: "JWT / httpOnly cookie authentication, an admin console and scoped API keys (kb:read / kb:search / chat:stream) with monthly quotas.",
    },
  },
];

const STEPS = [
  {
    step: "01",
    zh: { title: "创建知识库", desc: "按业务域建立独立知识库，配置分块大小与重叠。" },
    en: { title: "Create a knowledge base", desc: "Create a KB per domain and configure chunk size and overlap." },
  },
  {
    step: "02",
    zh: { title: "上传文档", desc: "上传后自动解析、分块并构建向量索引，进度实时可见。" },
    en: { title: "Upload documents", desc: "Documents are parsed, chunked and indexed automatically with live progress." },
  },
  {
    step: "03",
    zh: { title: "检索调试", desc: "用真实问题验证召回效果，调阈值与权重并沉淀评测。" },
    en: { title: "Debug retrieval", desc: "Validate recall with real questions, tune thresholds and save evaluations." },
  },
  {
    step: "04",
    zh: { title: "接入使用", desc: "在问答工作台使用，或通过开放 API Key 集成到业务系统。" },
    en: { title: "Integrate", desc: "Use the Q&A workspace or integrate via scoped open API keys." },
  },
];

const COPY: Record<Language, Record<string, string>> = {
  zh: {
    loading: "正在加载...",
    navCapabilities: "平台能力",
    navWorkflow: "使用流程",
    navHelp: "帮助文档",
    login: "登录",
    register: "免费注册",
    badge: "企业级多租户 RAG 知识库问答平台",
    heroLine1: "让企业知识",
    heroLine2: "可检索、可追溯、可评测",
    heroDesc: "从文档解析、两路混合检索到带引用的流式问答，NexusRAG 提供一条可验证的 RAG 全链路，并开放检索调试、评测沉淀与 API 接入能力。",
    ctaPrimary: "免费注册并进入控制台",
    ctaSecondary: "查看帮助文档",
    privacy: "数据按租户隔离，仅用于本租户检索，不用于模型训练",
    capTitle: "平台能力",
    capSub: "覆盖知识入库、检索、问答与运维的完整链路",
    flowTitle: "四步跑通业务链路",
    flowSub: "从空知识库到可被业务系统调用的问答服务",
    arch1Title: "统一接入层",
    arch1: "JWT / httpOnly Cookie 双通道鉴权，开放 API Key 支持第三方以 X-API-Key 调用，兼容浏览器与系统集成。",
    arch2Title: "检索与生成层",
    arch2: "向量检索与全文检索融合、短编号精确召回、相关性阈值过滤；默认词法重叠兜底重排，可按需外接语义重排模型；Agent 支持内置工具与租户自注册 MCP 工具。",
    arch3Title: "数据与观测层",
    arch3: "租户级数据隔离、RAG Traces 记录链路耗时与 Token，检索评测沉淀 Precision@K / MRR，支撑持续调优。",
    noticeTitle: "运行与可用性说明",
    notice: "当前默认未启用外部语义重排模型，重排使用词法重叠兜底（非神经语义重排）。托管免费实例可能休眠，冷启动唤醒通常约需 2–4 分钟；未配置外部保活时不承诺 SLA 或常驻可用性。",
    footerCopy: "© 2026 NexusRAG · 企业级知识库问答工作台",
    footerPrivacy: "数据按租户隔离，仅用于本租户检索，不用于模型训练",
    help: "帮助文档",
    terms: "服务条款",
    policy: "隐私政策",
    signup: "注册",
  },
  en: {
    loading: "Loading...",
    navCapabilities: "Capabilities",
    navWorkflow: "Workflow",
    navHelp: "Help & Docs",
    login: "Sign in",
    register: "Sign up free",
    badge: "Enterprise multi-tenant RAG knowledge platform",
    heroLine1: "Make enterprise knowledge",
    heroLine2: "searchable, traceable, measurable",
    heroDesc: "From document parsing and two-way hybrid retrieval to cited streaming answers, NexusRAG delivers a verifiable end-to-end RAG stack with retrieval debugging, evaluation and API access.",
    ctaPrimary: "Sign up and open the workspace",
    ctaSecondary: "Read the docs",
    privacy: "Tenant-isolated data, used only for your tenant's retrieval, never for model training",
    capTitle: "Platform capabilities",
    capSub: "End-to-end coverage from ingestion to retrieval, Q&A and operations",
    flowTitle: "Go live in four steps",
    flowSub: "From an empty knowledge base to a Q&A service your systems can call",
    arch1Title: "Unified access layer",
    arch1: "JWT / httpOnly cookie auth plus scoped API keys via X-API-Key for browser and system integrations.",
    arch2Title: "Retrieval & generation layer",
    arch2: "Vector + full-text hybrid retrieval, exact short-code recall and relevance thresholds. Lexical-overlap reranking by default with optional external semantic reranking; the agent supports built-in tools and tenant-registered MCP tools.",
    arch3Title: "Data & observability layer",
    arch3: "Tenant-level isolation, RAG traces for latency and tokens, and Precision@K / MRR evaluation for continuous tuning.",
    noticeTitle: "Operations & availability notice",
    notice: "No external semantic reranker is enabled by default; reranking uses lexical overlap (not neural reranking). Free hosted instances may sleep; cold starts usually take about 2–4 minutes. No SLA or always-on guarantee is provided unless external keep-alive is configured.",
    footerCopy: "© 2026 NexusRAG · Enterprise knowledge Q&A workspace",
    footerPrivacy: "Tenant-isolated data, used only for your tenant's retrieval, never for model training",
    help: "Help & Docs",
    terms: "Terms of Service",
    policy: "Privacy Policy",
    signup: "Sign up",
  },
};

export default function HomePage() {
  const router = useRouter();
  const { language, setLanguage } = useWorkspaceStore();
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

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

  const c = COPY[language] ?? COPY.zh;

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#090D16] text-slate-400 flex items-center justify-center text-sm">
        {c.loading}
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
        <header className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#2563EB]/15 text-blue-400 border border-blue-500/20 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <span className="font-semibold tracking-tight">NexusRAG</span>
          </div>
          <nav className="hidden sm:flex items-center gap-6 text-xs text-slate-400">
            <a href="#capabilities" className="hover:text-slate-100 transition-colors">{c.navCapabilities}</a>
            <a href="#workflow" className="hover:text-slate-100 transition-colors">{c.navWorkflow}</a>
            <Link href="/help" className="hover:text-slate-100 transition-colors">{c.navHelp}</Link>
          </nav>
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-slate-700/80 p-0.5 text-[11px]" role="group" aria-label={language === "zh" ? "语言切换" : "Language switch"}>
              {(["zh", "en"] as Language[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  aria-pressed={language === lang}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    language === lang ? "bg-[#2563EB] text-white" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {lang === "zh" ? "中文" : "EN"}
                </button>
              ))}
            </div>
            <Link
              href="/login"
              className="px-3.5 py-2 rounded-xl border border-slate-700/80 text-xs text-slate-300 hover:bg-slate-800/60 transition-colors"
            >
              {c.login}
            </Link>
            <Link
              href="/register"
              className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              {c.register}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </header>

        {/* Hero */}
        <section className="max-w-4xl mx-auto px-5 pt-16 pb-14 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/25 bg-blue-500/10 text-[11px] text-blue-300">
            <Layers className="w-3.5 h-3.5" />
            {c.badge}
          </div>
          <h1 className="mt-5 text-3xl sm:text-5xl font-bold tracking-tight leading-tight">
            {/* P1-06：英文模式下两行 hero 文案拼为一句，必须渲染显式空格，避免 knowledge+searchable 粘连 */}
            <span className="block sm:inline">{c.heroLine1}</span>
            <span className="bg-gradient-to-r from-blue-400 to-sky-300 bg-clip-text text-transparent sm:ml-2">{" "}{c.heroLine2}</span>
          </h1>
          <p className="mt-5 text-sm sm:text-base text-slate-400 max-w-2xl mx-auto leading-relaxed">
            {c.heroDesc}
          </p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/register"
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              {c.ctaPrimary}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/help"
              className="w-full sm:w-auto px-6 py-3 rounded-xl border border-slate-700/80 text-slate-300 hover:bg-slate-800/60 text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              {c.ctaSecondary}
            </Link>
          </div>
          <p className="mt-4 text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            <Lock className="w-3 h-3" />
            {c.privacy}
          </p>
        </section>

        {/* 能力矩阵 */}
        <section id="capabilities" className="max-w-6xl mx-auto px-5 pb-16">
          <div className="text-center mb-8">
            <h2 className="text-xl font-semibold">{c.capTitle}</h2>
            <p className="mt-2 text-xs text-slate-400">{c.capSub}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {CAPABILITIES.map(({ icon: Icon, zh, en }) => {
              const item = language === "en" ? en : zh;
              return (
                <div
                  key={zh.title}
                  className="p-5 rounded-2xl border border-slate-800/80 bg-[#111827]/70 hover:border-blue-500/40 transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-[#2563EB]/12 text-blue-400 flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <h3 className="mt-3.5 text-sm font-semibold">{item.title}</h3>
                  <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 使用流程 */}
        <section id="workflow" className="max-w-6xl mx-auto px-5 pb-16">
          <div className="text-center mb-8">
            <h2 className="text-xl font-semibold">{c.flowTitle}</h2>
            <p className="mt-2 text-xs text-slate-400">{c.flowSub}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {STEPS.map(({ step, zh, en }) => {
              const item = language === "en" ? en : zh;
              return (
                <div key={step} className="p-5 rounded-2xl border border-slate-800/80 bg-[#111827]/50">
                  <div className="text-[11px] font-mono text-blue-400">{step}</div>
                  <h3 className="mt-2 text-sm font-semibold">{item.title}</h3>
                  <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 架构说明 */}
        <section className="max-w-6xl mx-auto px-5 pb-16 space-y-4">
          <div className="p-6 sm:p-8 rounded-2xl border border-slate-800/80 bg-gradient-to-br from-[#111827] to-[#0B1220]">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
              <div>
                <div className="font-semibold text-slate-200">{c.arch1Title}</div>
                <p className="mt-2 text-slate-400 leading-relaxed">{c.arch1}</p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">{c.arch2Title}</div>
                <p className="mt-2 text-slate-400 leading-relaxed">{c.arch2}</p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">{c.arch3Title}</div>
                <p className="mt-2 text-slate-400 leading-relaxed">{c.arch3}</p>
              </div>
            </div>
          </div>
          {/* 4.2 运行配置与能力说明：诚实呈现词法兜底与免费实例可用性 */}
          <div className="p-4 sm:p-5 rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] text-[11px] text-amber-200/90 leading-relaxed">
            <div className="font-semibold text-amber-200 mb-1">{c.noticeTitle}</div>
            <p>{c.notice}</p>
          </div>
        </section>

        {/* 底部 CTA + 页脚 */}
        <footer className="border-t border-slate-800/80">
          <div className="max-w-6xl mx-auto px-5 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-[11px] text-slate-500 space-y-1 text-center sm:text-left">
              <div>{c.footerCopy}</div>
              <div>{c.footerPrivacy}</div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
              <Link href="/help" className="hover:text-slate-200 transition-colors">{c.help}</Link>
              <Link href="/legal#privacy" className="hover:text-slate-200 transition-colors">{c.policy}</Link>
              <Link href="/legal#terms" className="hover:text-slate-200 transition-colors">{c.terms}</Link>
              <Link href="/login" className="hover:text-slate-200 transition-colors">{c.login}</Link>
              <Link href="/register" className="hover:text-slate-200 transition-colors">{c.signup}</Link>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
