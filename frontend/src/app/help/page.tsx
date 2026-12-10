"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, CircleHelp, Code2, MessageSquare, Rocket } from "lucide-react";
import { loadStoredTheme, resolveDark } from "../../stores/useWorkspaceStore";
import { MarkdownView } from "../../components/MarkdownView";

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
    q: "如何邀请同事加入团队？",
    a: "团队所有者或管理员在「团队成员」页点击「邀请成员」，选择角色与有效期后生成邀请链接；对方通过链接注册即自动加入当前租户，共享知识库与工具。只读成员可以查看内容但不能创建或修改数据。",
  },
  {
    q: "账号被禁用或忘记密码怎么办？",
    a: "账号被禁用后无法登录，请联系全局管理员在「管理控制台 → 用户管理」中启用或重置密码；重置后会生成一次性临时密码，建议登录后立即修改为自己的密码。",
  },
  {
    q: "提问或检索提示「上游模型服务限流」怎么办？",
    a: "平台使用的模型服务存在每分钟请求数（RPM）配额限制，大文档索引期间更容易触发。请稍等约 1 分钟后重试；持续出现请联系管理员检查模型服务配额。",
  },
];

const API_DOC = [
  "### 认证方式",
  "",
  "在「个人中心 → API Key」创建密钥后，所有开放接口通过请求头携带 `X-API-Key`：",
  "",
  "```bash",
  "X-API-Key: nxr_xxxxxxxxxxxxxxxx",
  "```",
  "",
  "> 明文密钥仅在创建时展示一次；如怀疑泄露，请立即吊销并重新创建。",
  "",
  "### 常用接口",
  "",
  "| 方法 | 路径 | 说明 |",
  "| --- | --- | --- |",
  "| GET | /api/kb | 知识库列表 |",
  "| GET | /api/kb/{kbId}/documents | 文档列表与处理状态 |",
  "| POST | /api/kb/{kbId}/search-debug | 单点检索调试（返回得分与命中） |",
  "| GET | /api/conversations | 会话列表 |",
  "| GET | /api/conversations/{id}/messages | 历史消息与引用 |",
  "| POST | /api/chat/stream | SSE 流式问答（kbId / question / conversationId） |",
  "",
  "### cURL 示例",
  "",
  "```bash",
  "curl -X GET https://rag-agent-backend-4045.onrender.com/api/kb \\",
  "  -H \"X-API-Key: nxr_xxxxxxxxxxxxxxxx\"",
  "```",
  "",
  "### Python 示例",
  "",
  "```python",
  "import requests",
  "",
  "BASE = \"https://rag-agent-backend-4045.onrender.com\"",
  "HEADERS = {\"X-API-Key\": \"nxr_xxxxxxxxxxxxxxxx\"}",
  "",
  "# 1) 查看知识库",
  "kbs = requests.get(f\"{BASE}/api/kb\", headers=HEADERS, timeout=30).json()",
  "print(kbs[\"data\"])",
  "",
  "# 2) 流式问答",
  "with requests.post(",
  "    f\"{BASE}/api/chat/stream\",",
  "    headers={**HEADERS, \"Content-Type\": \"application/json\"},",
  "    json={\"kbId\": 1, \"question\": \"差旅报销标准是多少？\"},",
  "    stream=True,",
  "    timeout=120,",
  ") as resp:",
  "    for line in resp.iter_lines(decode_unicode=True):",
  "        if line:",
  "            print(line)",
  "```",
  "",
  "### 错误码对照",
  "",
  "| code | 含义 | 处理建议 |",
  "| --- | --- | --- |",
  "| 400 | 参数错误 | 检查必填字段、文件格式与大小 |",
  "| 401 | 未登录或凭证无效 | 重新登录，或检查 API Key 是否被吊销 |",
  "| 403 | 无权限 | 确认账号角色与租户归属，只读成员不可写 |",
  "| 404 | 资源不存在 | 确认知识库/会话 ID 属于当前账号 |",
  "| 409 | 冲突 | 知识库或文档重名，请更换名称 |",
  "| 429 | 限流 | 登录失败过多或模型 RPM 超限，稍后重试 |",
  "| 503 | 上游模型不可用 | 稍后重试；持续出现请联系管理员检查配额 |",
].join("\n");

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

        {/* API 接入 */}
        <section id="api" className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#2563EB]" />
            开放 API 接入
          </h2>
          <p className={`text-[11px] ${subtleText}`}>
            第三方系统可使用 API Key 调用平台能力。密钥在「个人中心 → API Key」创建，明文仅展示一次。
          </p>
          <MarkdownView content={API_DOC} />
        </section>

        {/* 密码找回（登录页「忘记密码」入口锚点） */}
        <section id="reset-password" className={`p-5 rounded-2xl border space-y-2 ${cardBg}`}>
          <h2 className="text-sm font-semibold">忘记密码怎么办</h2>
          <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
            <li>先确认账号未被临时锁定：连续登录失败 5 次会锁定 15 分钟，等待后自动解锁。</li>
            <li>如确认忘记密码，请联系团队所有者/管理员在「管理控制台 → 用户管理」中重置密码。</li>
            <li>重置后系统会生成一次性临时密码，请登录后立即在「个人中心」修改为自己的密码。</li>
            <li>无法联系管理员时，可发邮件至
              <a href="mailto:1181264839@qq.com" className="text-[#2563EB] hover:underline mx-0.5">1181264839@qq.com</a>
              并附上用户名与注册时间。
            </li>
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
