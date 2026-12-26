"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ScrollText } from "lucide-react";
import { loadStoredLanguage, loadStoredTheme, resolveDark, useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { SupportLinks } from "../../components/SupportLinks";
import { OPERATOR_NAME, ICP_NUMBER } from "../../lib/support";

const SECTIONS = [
  {
    id: "privacy",
    zh: {
      title: "隐私政策",
      paragraphs: [
        "我们仅收集提供服务所必需的信息：账号用户名、加密后的密码、可选邮箱、你上传的文档与对话内容，以及用于排障的调用日志（RAG Traces）。",
        "数据按租户隔离，仅用于当前租户的检索与问答，不用于模型训练，也不向无关第三方共享。",
        "个人对话内容仅本人可见并由本人删除；团队所有者/管理员可在会话治理中查看会话元数据（不含正文）并删除异常会话（写入审计日志）。Traces 默认保留 30 天自动清理，普通成员仅见本人记录，团队所有者/管理员可审计查看本租户记录。",
        "分享链接由你主动开启，任何获得链接的人均可免登录只读查看对应会话；请勿公开包含敏感信息的链接，取消分享后链接立即失效。",
        "如需查询、更正或删除个人信息，或对数据处理有疑问，请使用下方官方反馈渠道，或联系团队所有者/管理员。",
      ],
    },
    en: {
      title: "Privacy Policy",
      paragraphs: [
        "We only collect information required to provide the service: your username, hashed password, optional email, uploaded documents and conversations, and call logs used for troubleshooting (RAG Traces).",
        "Data is isolated per tenant and used only for retrieval and Q&A within your tenant; it is never used for model training or shared with unrelated third parties.",
        "Personal conversations are private to you and deleted by you; tenant owners/admins can view conversation metadata only (not content) in governance tools and delete abnormal conversations with audit logging. Traces are retained for 30 days by default; members see only their own traces while tenant owners/admins can audit tenant traces.",
        "Share links are enabled only by you, and anyone with the link can view that conversation read-only without signing in; never publish links containing sensitive information — revoking a share invalidates the link immediately.",
        "To access, correct or delete personal information, or for data-processing questions, use the official feedback channels below or contact your team owner/administrator.",
      ],
    },
  },
  {
    id: "terms",
    zh: {
      title: "服务条款",
      paragraphs: [
        "本平台提供知识库入库、向量 + 全文两路混合检索、问答与相关运维能力，按现状提供。支持外接语义重排模型；未配置外部语义重排模型时使用词法重叠兜底（非神经语义重排）。托管免费实例可能休眠，冷启动唤醒通常约需 2–4 分钟；未配置外部保活时不承诺 SLA 或常驻可用性，模型服务限流与冷启动可能影响响应时效。",
        "你应保证上传内容合法合规，不包含违反法律法规或侵犯第三方权益的信息；因上传内容产生的责任由上传者承担。",
        "账号与 API Key 仅限本人或本团队使用，请妥善保管；如发现泄露，请立即修改密码或吊销密钥。",
        "平台可能为改进体验调整功能与界面，并在版本公告中说明用户可见变化；涉及数据处理的重大变更将另行提示。",
        "运营主体与备案信息公示见页面底部核验区块。",
      ],
    },
    en: {
      title: "Terms of Service",
      paragraphs: [
        "This platform provides knowledge-base ingestion, two-way hybrid retrieval (vector + fulltext), Q&A and related operations on an as-is basis. External semantic reranking is supported; when not configured, lexical overlap fallback is used (not neural semantic reranking). Hosted free instances may sleep and typically take about 2–4 minutes to wake up from cold start; no SLA or continuous-availability guarantee is offered without external keep-alive, and cold starts or model rate limits may affect latency.",
        "You are responsible for ensuring uploaded content is lawful and does not infringe third-party rights; responsibility for uploaded content lies with the uploader.",
        "Accounts and API keys are for your own or your team's use only — keep them safe, and change the password or revoke keys immediately if leaked.",
        "We may adjust features and UI to improve the experience and document user-visible changes in release notes; material changes to data processing will be announced separately.",
        "See the operator and filing verification block below.",
      ],
    },
  },
];

export default function LegalPage() {
  const { language, setLanguage } = useWorkspaceStore();
  const [darkMode, setDarkMode] = useState(false);
  const isEn = language === "en";

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

  useEffect(() => {
    setDarkMode(resolveDark(loadStoredTheme()));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDarkMode(resolveDark(loadStoredTheme()));
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  // 兼容 /legal#terms、/legal#privacy 与 /legal?section=terms：水合后滚动到对应小节
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const section = params.get("section") || window.location.hash.replace(/^#/, "");
      if (section) {
        document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, []);

  const cardBg = darkMode ? "bg-[#1E293B] border-slate-800" : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const pageBg = darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900";
  const headerBg = darkMode ? "bg-[#0F172A]/90 border-slate-800" : "bg-white/90 border-slate-200";

  return (
    <div className={`min-h-screen flex flex-col ${pageBg}`}>
      <header className={`min-h-14 px-4 md:px-6 py-2 border-b backdrop-blur-sm flex flex-wrap items-center justify-between gap-2 shrink-0 sticky top-0 z-10 ${headerBg}`}>
        <div className="flex items-center gap-2.5">
          <ScrollText className="w-4 h-4 text-[#2563EB]" />
          <div>
            <h1 className="text-sm font-semibold">{isEn ? "Privacy Policy & Terms of Service" : "隐私政策与服务条款"}</h1>
            <p className={`text-[11px] ${subtleText}`}>
              {isEn ? "How data is used and the basic rules for using the platform" : "数据如何被使用，以及使用平台的基本约定"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 text-[11px]">
            {(["zh", "en"] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`px-2 py-1 rounded-lg border transition-colors ${
                  language === lang
                    ? "bg-[#2563EB] border-[#2563EB] text-white"
                    : `border-slate-300 dark:border-slate-700 ${subtleText}`
                }`}
              >
                {lang === "zh" ? "中文" : "EN"}
              </button>
            ))}
          </div>
          <Link
            href="/"
            className="px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-500/10 transition-colors shrink-0"
          >
            {isEn ? "Back to Home" : "返回首页"}
          </Link>
        </div>
      </header>

      <div className="flex-1 p-4 md:p-8 max-w-3xl w-full mx-auto space-y-4">
        <p className={`text-[11px] ${subtleText}`}>{isEn ? "Last updated: 2026-12-10" : "更新日期：2026-12-10"}</p>
        {SECTIONS.map((section) => {
          const content = isEn ? section.en : section.zh;
          return (
            <section key={section.id} id={section.id} className={`p-5 rounded-2xl border space-y-2.5 ${cardBg}`}>
              <h2 className="text-sm font-semibold">{content.title}</h2>
              {content.paragraphs.map((p, i) => (
                <p key={i} className="text-xs leading-relaxed">{p}</p>
              ))}
            </section>
          );
        })}

        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <h2 className="text-sm font-semibold">{isEn ? "Support & operator information" : "支持与运营主体信息"}</h2>
          <SupportLinks isEn={isEn} />
          <div className={`text-xs space-y-1 pt-2 border-t border-inherit ${subtleText}`}>
            <h3 className="font-semibold text-inherit">{isEn ? "Operator and filing information" : "运营主体与备案信息"}</h3>
            <p>{isEn ? `Operator: ${OPERATOR_NAME || "not yet published"}` : `运营主体：${OPERATOR_NAME || "暂未公示"}`}</p>
            <p>{isEn ? `ICP filing: ${ICP_NUMBER || "not yet published"}` : `ICP 备案号：${ICP_NUMBER || "暂未公示"}`}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
