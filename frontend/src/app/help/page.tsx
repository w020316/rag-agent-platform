"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, CircleHelp, MessageSquare, Rocket } from "lucide-react";
import { loadStoredTheme, resolveDark, type ThemeMode } from "../../stores/useWorkspaceStore";

const FAQ = [
  {
    q: "为什么我的提问显示「未命中知识库」？",
    a: "请确认：1) 已在输入框下方选择了知识库；2) 知识库中已有文档且状态为「已就绪」；3) 问题与文档内容相关。系统设置了相关性阈值，与文档无关的问题会拒答而非硬引。",
  },
  {
    q: "上传文档后一直显示「排队中/处理中」？",
    a: "文档解析、切片、向量化需要时间，取决于文件大小与后端负载（冷启动时更慢）。大文档向量化期间会实时显示已完成的分片数，也可以点击「取消」中止处理；若长时间无进展或显示「失败」，可点击文档行的重建索引按钮重试。",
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
    a: "在「MCP 工具」页点击工具卡片的试运行按钮做健康检查，试运行结果面板会展示完整响应、耗时与状态。常见原因：端点需要鉴权（请在工具的进阶配置里添加 Authorization 等请求头）、目标服务限流、超时时间过短。",
  },
  {
    q: "引用角标和「参考来源」是什么关系？",
    a: "回答正文的 [1]、[2] 角标对应下方「参考来源」列表，点击可查看引用原文。若本次回答没有引用知识库内容，页面会明确提示「仅供参考」。",
  },
  {
    q: "提问或检索提示「上游模型服务限流」怎么办？",
    a: "平台使用的模型服务存在每分钟请求数（RPM）配额限制，大文档索引期间更容易触发。请稍等约 1 分钟后重试；持续出现请联系管理员检查模型服务配额。",
  },
];

export default function PublicHelpPage() {
  // 公开页面：不依赖登录态；主题从 localStorage 初始化并跟随系统
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const stored = loadStoredTheme();
    setDarkMode(resolveDark(stored));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDarkMode(resolveDark(loadStoredTheme()));
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const cardBg = darkMode ? "bg-[#1E293B] border-slate-800" : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const pageBg = darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900";
  const headerBg = darkMode ? "bg-[#0F172A]/90 border-slate-800" : "bg-white/90 border-slate-200";

  return (
    <div className={`min-h-screen flex flex-col ${pageBg}`}>
      <header className={`h-14 px-4 md:px-6 border-b backdrop-blur-sm flex items-center justify-between shrink-0 sticky top-0 z-10 ${headerBg}`}>
        <div className="flex items-center gap-3">
          <div className="min-w-0">
            <h1 className="text-sm font-semibold flex items-center gap-1.5">
              <CircleHelp className="w-4 h-4 text-[#2563EB]" />
              帮助与文档
            </h1>
            <p className={`text-[11px] ${subtleText}`}>使用指南、常见问题与反馈渠道</p>
          </div>
        </div>
        <Link
          href="/chat"
          className="px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium transition-colors shrink-0"
        >
          进入工作台
        </Link>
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
            <li>等待索引：文档状态从「排队中」流转到「已就绪」后即可检索；大文档会实时显示向量化进度，可随时取消。</li>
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

        {/* 反馈渠道（轻微 #20：移除占位符链接，使用真实可达渠道） */}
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
              邮件支持：
              <a href="mailto:1181264839@qq.com" className="text-[#2563EB] hover:underline ml-1">
                1181264839@qq.com
              </a>
            </li>
            <li className={subtleText}>平台功能问题请在反馈中附上：操作页面、时间点与问题截图，便于快速定位。</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
