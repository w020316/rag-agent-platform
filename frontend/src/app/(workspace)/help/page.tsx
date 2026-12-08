"use client";

import React from "react";
import { BookOpen, CircleHelp, Menu, MessageSquare, Rocket } from "lucide-react";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

const FAQ = [
  {
    q: "为什么我的提问显示「未命中知识库」？",
    a: "请确认：1) 已在输入框下方选择了知识库；2) 知识库中已有文档且状态为「已就绪」；3) 问题与文档内容相关。系统设置了相关性阈值，与文档无关的问题会拒答而非硬引。",
  },
  {
    q: "上传文档后一直显示「排队中/处理中」？",
    a: "文档解析、切片、向量化需要时间，取决于文件大小与后端负载（冷启动时更慢）。页面每 3 秒自动刷新状态；若长时间无进展或显示「失败」，可点击文档行的重建索引按钮重试。",
  },
  {
    q: "登录失败次数限制是什么？",
    a: "连续登录失败 5 次将临时锁定 15 分钟，锁定结束后可自动重试。忘记密码可联系管理员在「管理控制台」重置。",
  },
  {
    q: "如何让外部系统调用平台能力？",
    a: "在「个人中心 → API Key」创建密钥，第三方以请求头 X-API-Key: nxr_... 调用开放接口，例如 GET /api/kb（知识库列表）、POST /api/chat/stream（流式问答）。明文密钥仅创建时展示一次。",
  },
  {
    q: "MCP 工具调用失败怎么办？",
    a: "在「MCP 工具」页点击工具卡片的试运行按钮做健康检查。常见原因：端点需要鉴权（请在工具的进阶配置里添加 Authorization 等请求头）、目标服务限流、超时时间过短。",
  },
  {
    q: "引用角标和「参考来源」是什么关系？",
    a: "回答正文的 [1]、[2] 角标对应下方「参考来源」列表，点击可查看引用原文。若本次回答没有引用知识库内容，页面会明确提示「仅供参考」。",
  },
];

export default function HelpPage() {
  const { darkMode, setSidebarOpen } = useWorkspaceStore();

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 ${
        darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900"
      }`}
    >
      <header
        className={`h-14 px-4 md:px-6 border-b backdrop-blur-sm flex items-center justify-between shrink-0 ${headerBg}`}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl hover:bg-slate-500/10 transition-colors"
            aria-label="打开侧边栏"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-sm font-semibold flex items-center gap-1.5">
              <CircleHelp className="w-4 h-4 text-[#2563EB]" />
              帮助与文档
            </h1>
            <p className={`text-[11px] ${subtleText}`}>使用指南、常见问题与反馈渠道</p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-3xl w-full mx-auto space-y-6">
        {/* 快速上手 */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Rocket className="w-4 h-4 text-[#2563EB]" />
            快速上手
          </h2>
          <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
            <li>创建知识库：进入「知识库管理」，点击「新建知识库」（可在高级配置中调整分块参数）。</li>
            <li>上传文档：支持 .pdf / .docx / .md / .txt / .csv / .json，单文件 ≤ 10MB，支持批量拖拽上传。</li>
            <li>等待索引：文档状态从「排队中」流转到「已就绪」后即可检索。</li>
            <li>开始提问：在「智能问答」页选择知识库并提问，回答附带引用角标可点击溯源。</li>
            <li>调试与评估：在「检索调试」页可查看三路检索得分、标注相关性并沉淀 Precision@K / MRR 评估。</li>
          </ol>
        </section>

        {/* 常见问题 */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#2563EB]" />
            常见问题
          </h2>
          <div className="space-y-3">
            {FAQ.map((item) => (
              <details
                key={item.q}
                className={`p-3 rounded-xl border text-xs ${
                  darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                }`}
              >
                <summary className="font-medium cursor-pointer">{item.q}</summary>
                <p className={`mt-2 leading-relaxed ${subtleText}`}>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* 反馈渠道 */}
        <section className={`p-5 rounded-2xl border space-y-2 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#2563EB]" />
            反馈与支持
          </h2>
          <p className={`text-xs leading-relaxed ${subtleText}`}>
            发现问题或需要新功能，请通过以下渠道反馈：
          </p>
          <ul className="list-disc list-inside text-xs space-y-1">
            <li>
              项目仓库 Issues：
              <a
                href="https://github.com/your-org/nexusrag/issues"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#2563EB] hover:underline ml-1"
              >
                github.com/your-org/nexusrag/issues
              </a>
            </li>
            <li>
              邮件支持：
              <a href="mailto:admin@nexusrag.local" className="text-[#2563EB] hover:underline ml-1">
                admin@nexusrag.local
              </a>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
