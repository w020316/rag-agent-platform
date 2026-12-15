"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, CircleHelp, Code2, MessageSquare, Rocket } from "lucide-react";
import { loadStoredTheme, resolveDark, useWorkspaceStore, loadStoredLanguage } from "../../stores/useWorkspaceStore";
import { MarkdownView } from "../../components/MarkdownView";
import { AutoTranslate } from "../../components/AutoTranslate";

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
    a: "连续登录失败 5 次将临时锁定 15 分钟，锁定结束后可自动重试。忘记密码可通过登录页「忘记密码」用绑定邮箱找回（平台已配置邮件服务时），或联系团队所有者/管理员在「团队成员」页重置密码。",
  },
  {
    q: "如何让外部系统调用平台能力？",
    a: "在「个人中心 → API Key」创建密钥，第三方以请求头 X-API-Key: nxr_... 调用开放接口，例如 GET /api/kb（知识库列表）、POST /api/chat/stream（流式问答）。明文密钥仅创建时展示一次。",
  },
  {
    q: "MCP 工具调用失败怎么办？",
    a: "在「MCP 工具」页点击工具卡片的试运行按钮做健康检查，试运行参数会按「参数 Schema」自动生成示例值，可编辑后重跑；结果面板会展示完整响应、耗时与状态。常见原因：端点需要鉴权（请在工具的进阶配置里添加 Authorization 等请求头）、目标服务限流、超时时间过短。注册工具时建议填写参数 Schema（JSON Schema 格式），这样 Agent 在对话中能准确构造调用参数。",
  },
  {
    q: "如何注册自定义 MCP 工具？",
    a: "在「MCP 工具」页点击「注册新工具」，填写工具名称（字母/数字/下划线）、功能描述、接口 URL 与参数 Schema（JSON Schema 格式，可选但强烈建议）。注册后工具卡片支持编辑（名称不可改）、启用/禁用、试运行与删除；只有启用状态的工具才会被 Agent 在对话中调用。",
  },
  {
    q: "引用角标和「参考来源」是什么关系？",
    a: "回答正文的 [1]、[2] 角标对应下方「参考来源」列表，点击可查看引用原文。若本次回答没有引用知识库内容，页面会明确提示「仅供参考」。",
  },
  {
    q: "如何邀请同事加入团队？",
    a: "团队所有者或管理员在「团队成员」页点击「邀请成员」，选择角色与有效期后生成邀请链接；对方通过链接注册即自动加入当前租户，共享知识库与工具。邀请码一次性使用，过期或撤销后立即失效。只读成员可以查看内容但不能创建或修改数据；管理员可以管理成员与邀请。",
  },
  {
    q: "如何调整检索的 TopK 和相关性阈值？",
    a: "问答输入框下方的 TopK 下拉可选择每次召回的分块数量（1~20）；点击「高级」展开相关性阈值，调低（0.05~0.15）更容易召回、调高（0.3 以上）更严格。想要精确观察每个分块的得分，请使用「检索调试」页。",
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
  const { language, setLanguage } = useWorkspaceStore();

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

  useEffect(() => {
    const stored = loadStoredTheme();
    setDarkMode(resolveDark(stored));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDarkMode(resolveDark(loadStoredTheme()));
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // 与工作台保持一致：将主题同步到 html.dark，确保全局 dark: 样式生效
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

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
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 text-[11px]">
            <button
              type="button"
              onClick={() => {
                const next = darkMode ? "light" : "dark";
                localStorage.setItem("nexusrag_theme", next);
                setDarkMode(next === "dark");
              }}
              className={`px-2 py-1 rounded-lg border transition-colors border-slate-300 dark:border-slate-700 ${subtleText}`}
              aria-label="切换明暗主题"
              title="切换主题"
            >
              {darkMode ? "浅色" : "深色"}
            </button>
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
            href="/chat"
            className="px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium transition-colors shrink-0"
          >
            进入工作台
          </Link>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 md:p-8 max-w-3xl w-full mx-auto space-y-6">
        {/* 快速上手 */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Rocket className="w-4 h-4 text-[#2563EB]" />
            快速上手
          </h2>
          <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
            <li>创建知识库：进入「知识库管理」，点击「新建知识库」（可在高级配置中调整分块参数）。</li>
            <li>上传文档：支持 .pdf / .docx / .md / .txt / .csv / .json；单文件 ≤ 10MB 直接上传，10MB–100MB 自动分片续传（中断可继续），支持批量拖拽上传。</li>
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

        {/* 管理控制台与检索评估方法（缺失内容 #6：管理员视角文档） */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#2563EB]" />
            管理控制台与检索评估
          </h2>
          <div className="text-xs leading-relaxed space-y-3">
            <div>
              <p className="font-medium mb-1">管理控制台（仅全局管理员可见）</p>
              <ul className="list-disc list-inside space-y-1 opacity-90">
                <li>用量统计与趋势：按时间范围查看用户 / 知识库 / 会话 / 消息 / 检索的新增量，以及点赞 / 点踩反馈计数。</li>
                <li>系统健康：数据库连通性、请求失败率、24 小时平均检索耗时。</li>
                <li>阈值与限流：可在线调整相关性阈值与每分钟请求限流，保存后即时生效，无需重启。</li>
                <li>用户管理：角色调整（user / admin）、重置密码（生成一次性临时密码）、启用 / 禁用 / 删除账号；所有敏感操作都会记录在审计日志中。</li>
                <li>审计日志：记录重置密码、账号启停、知识库删除、邀请管理、成员角色变更等关键操作，可按动作 / 关键字 / 时间筛选。</li>
              </ul>
            </div>
            <div>
              <p className="font-medium mb-1">检索质量评估方法</p>
              <ul className="list-disc list-inside space-y-1 opacity-90">
                <li>
                  <b>Precision@K</b>：在标注过的检索结果中，判断为相关的比例。例如 Top-5 中标注 4 条且 3 条相关，Precision@5 = 3/4 = 0.75，衡量「返回的结果有多少是靠谱的」。
                </li>
                <li>
                  <b>MRR（平均倒数排名）</b>：第一条相关结果出现位置的倒数。排第 1 位得 1.0、第 2 位得 0.5、未命中得 0，衡量「正确答案排得靠不靠前」。
                </li>
                <li>沉淀方式：在「检索调试」页执行检索并标注相关性后保存评估；也可在 RAG Traces 表中一键「沉淀」，把线上真实问答转为评估用例（默认把命中分块标注为相关，可复核调整）。</li>
                <li>批量回归：在「检索调试」页创建评测批次（问题 | 期望分块 ID），对比不同版本批次的 Precision / MRR 变化，用于验证阈值或模型调整的效果。</li>
                <li>阈值影响：服务端相关性阈值（默认 0.20）会过滤低分分块——调高会减少引用但更精准，调低会召回更多但可能引入弱相关引用。</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 密码找回（登录页「忘记密码」入口锚点） */}
        <section id="reset-password" className={`p-5 rounded-2xl border space-y-2 ${cardBg}`}>
          <h2 className="text-sm font-semibold">忘记密码怎么办</h2>
          <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
            <li>先确认账号未被临时锁定：连续登录失败 5 次会锁定 15 分钟，等待后自动解锁。</li>
            <li>若注册时填写了邮箱且平台已配置邮件服务：在登录页点击「忘记密码」，输入用户名或邮箱获取重置链接。</li>
            <li>否则请联系团队所有者/管理员在「团队成员」页重置你的登录密码；全局管理员也可在「管理控制台 → 用户管理」中重置（生成一次性临时密码）。</li>
            <li>通过临时密码或管理员提供的密码登录后，请立即在「个人中心 → 修改密码」改为自己的密码。</li>
            <li>无法联系管理员时，可发邮件至
              <a href="mailto:support@nexusrag.app" className="text-[#2563EB] hover:underline mx-0.5">support@nexusrag.app</a>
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
              <a href="mailto:support@nexusrag.app" className="text-[#2563EB] hover:underline ml-1">
                support@nexusrag.app
              </a>
            </li>
            <li className={subtleText}>平台功能问题请在反馈中附上：操作页面、时间点与问题截图，便于快速定位。</li>
          </ul>
        </section>
      </main>
      {/* EN 语言偏好下对帮助页文案做字典翻译（缺失功能 #3） */}
      <AutoTranslate />
    </div>
  );
}
