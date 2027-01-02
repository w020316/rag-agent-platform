"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, CircleHelp, Code2, ListTree, MessageSquare, Rocket, Search, ThumbsDown, ThumbsUp } from "lucide-react";
import { loadStoredTheme, resolveDark, useWorkspaceStore, loadStoredLanguage } from "../../stores/useWorkspaceStore";
import { MarkdownView } from "../../components/MarkdownView";
import { SupportLinks } from "../../components/SupportLinks";
import { OpenApiDocs } from "../../components/OpenApiDocs";
import { SUPPORT_EMAIL } from "../../lib/support";

interface FaqItem {
  zh: { q: string; a: string };
  en: { q: string; a: string };
}

const FAQ: FaqItem[] = [
  {
    zh: {
      q: "为什么会提示请求过于频繁？如何恢复？",
      a: "平台按接口负载分级限流（管理端可调整每分钟基准上限，默认 30）：heavy 重资源桶（AI 提问流 /api/chat/stream、检索调试 search-debug、批量回归 /api/evaluations/batch、工具试运行）配额等于基准上限；普通业务写请求桶配额为 max(基准×3, 60)；GET/HEAD 等读取请求放宽至 max(基准×10, 200)；登录/注册按 IP 限 20 次/分钟，忘记密码限 5 次/分钟。遇到 429 时系统按 Retry-After 自动退避并显示倒计时，请稍候再试，不要连续重发。",
    },
    en: {
      q: "Why does \"requests too frequent\" appear and how do I recover?",
      a: "Rate limits are tiered by workload (admins adjust the base per-minute limit, default 30): the heavy bucket (chat streaming /api/chat/stream, search-debug, batch evaluation /api/evaluations/batch, tool test runs) uses the base limit; regular business writes get max(base*3, 60); GET/HEAD reads are relaxed to max(base*10, 200); login/register are limited to 20/min per IP and forgot-password to 5/min. On HTTP 429 the app backs off using Retry-After with a countdown notice—wait before retrying.",
    },
  },
  {
    zh: {
      q: "链路记录（Trace）谁能看到？Token 用量怎么理解？",
      a: "Trace 按本人/本租户管理者分级可见：普通成员仅能看到本人产生的链路记录，租户所有者与管理员可查看本租户记录。Trace 默认保留 30 天（管理端可在 1–365 天范围内配置），支持单条删除与清空本人记录。Token 列为本次问答的总 Token 用量（含检索上下文拼装进提示词的输入 Token 与模型输出 Token），由上游模型返回；若上游未上报则如实显示未上报。",
    },
    en: {
      q: "Who can see traces, and what does Token usage mean?",
      a: "Traces are visible by ownership and tenant role: members see only their own traces, while tenant owners/admins can view traces within their tenant. Traces are retained for 30 days by default (configurable 1–365 days in Admin), with single-delete and clear-my-traces supported. The Token column shows total tokens for that turn—including input tokens from retrieved context packed into the prompt plus completion tokens—as reported by the upstream model (shown as not reported when omitted).",
    },
  },
  {
    zh: {
      q: "为什么我的提问显示「未命中知识库」？",
      a: "请确认：1) 已在输入框下方选择了知识库；2) 知识库中已有文档且状态为「已就绪」；3) 问题与文档内容相关。系统设置了相关性阈值，与文档无关的问题会拒答而非硬引。",
    },
    en: {
      q: "Why does my question show \"no hit in knowledge base\"?",
      a: "Please confirm: 1) a knowledge base is selected under the composer; 2) it has documents with Ready status; 3) the question is related to the content. A relevance threshold makes off-topic questions refuse to answer rather than fabricate citations.",
    },
  },
  {
    zh: {
      q: "上传文档后一直显示「排队中/处理中」？",
      a: "文档解析、分块、向量化需要时间，取决于文件大小与后端负载（冷启动时更慢）。大文档向量化期间会实时显示已完成的分块数，也可以点击「取消」中止处理；若长时间无进展或显示「失败」，可点击文档行的重建索引按钮重试。",
    },
    en: {
      q: "Why is an uploaded document stuck in Queued/Processing?",
      a: "Parsing, chunking and vectorizing take time depending on file size and backend load (slower during cold start). Large documents show completed chunk counts live and you can click Cancel to abort; if stuck for long or marked Failed, use the row's rebuild-index button to retry.",
    },
  },
  {
    zh: {
      q: "登录失败次数限制是什么？",
      a: "连续登录失败 5 次将临时锁定 15 分钟，锁定结束后可自动重试。忘记密码可通过登录页「忘记密码」用绑定邮箱找回（平台已配置邮件服务时），或联系团队所有者/管理员在「团队成员」页重置密码。",
    },
    en: {
      q: "What is the login attempt limit?",
      a: "5 consecutive failures temporarily lock the account for 15 minutes; it unlocks automatically. Forgot your password? Use Forgot password on the sign-in page with your bound email (when platform mail is available), or ask a team owner/admin to reset it on the Team page.",
    },
  },
  {
    zh: {
      q: "如何让外部系统调用平台能力？",
      a: "在「个人中心 → API Key」创建密钥，第三方以请求头 X-API-Key: nxr_... 调用开放接口，例如 GET /api/kb（知识库列表）、POST /api/chat/stream（流式问答）。明文密钥仅创建时展示一次。",
    },
    en: {
      q: "How can external systems call the platform?",
      a: "Create a key in Profile → API Key; third parties call open endpoints with header X-API-Key: nxr_..., e.g. GET /api/kb (list knowledge bases) or POST /api/chat/stream (streaming Q&A). Plaintext is shown only once at creation.",
    },
  },
  {
    zh: {
      q: "MCP 工具调用失败怎么办？",
      a: "在「MCP 工具」页点击工具卡片的试运行按钮做健康检查，试运行参数会按「参数 Schema」自动生成示例值，可编辑后重跑；结果面板会展示完整响应、耗时与状态。常见原因：端点需要鉴权（请在工具的进阶配置里添加 Authorization 等请求头）、目标服务限流、超时时间过短。注册工具时建议填写参数 Schema（JSON Schema 格式），这样 Agent 在对话中能准确构造调用参数。",
    },
    en: {
      q: "What if an MCP tool call fails?",
      a: "Click the test-run button on a tool card for a health check; params are pre-filled from the Parameter Schema and editable before re-running; the result panel shows the full response, latency and status. Common causes: endpoint requires auth (add Authorization headers in advanced config), target service rate limits, or too-short timeout. Fill the Parameter Schema (JSON Schema) at registration so the Agent can construct call args accurately.",
    },
  },
  {
    zh: {
      q: "如何注册自定义 MCP 工具？",
      a: "在「MCP 工具」页点击「注册新工具」，填写工具名称（字母/数字/下划线）、功能描述、接口 URL 与参数 Schema（JSON Schema 格式，可选但强烈建议）。注册后工具卡片支持编辑（名称不可改）、启用/禁用、试运行与删除；只有启用状态的工具才会被 Agent 在对话中调用。",
    },
    en: {
      q: "How do I register a custom MCP tool?",
      a: "On the MCP Tools page click Register New Tool, then fill in the tool name (letters/digits/underscore), description, endpoint URL and parameter Schema (JSON Schema format — optional but strongly recommended). Tool cards support edit (name is immutable), enable/disable, test-run and delete; only enabled tools are callable by the Agent.",
    },
  },
  {
    zh: {
      q: "引用角标和「参考来源」是什么关系？",
      a: "回答正文的 [1]、[2] 角标对应下方「参考来源」列表，点击可查看引用原文。若本次回答没有引用知识库内容，页面会明确提示「仅供参考」。",
    },
    en: {
      q: "How do citation badges relate to References?",
      a: "Badges [1], [2] in the answer map to the References list below — click to view the cited source text. Answers that didn't use knowledge-base content are clearly marked \"for reference only\".",
    },
  },
  {
    zh: {
      q: "如何邀请同事加入团队？",
      a: "团队所有者或管理员在「团队成员」页点击「邀请成员」，选择角色与有效期后生成邀请链接；对方通过链接注册即自动加入当前租户，共享知识库与工具。邀请码一次性使用，过期或撤销后立即失效。只读成员可正常提问、检索并管理本人会话，但不能修改知识库、分享链接、成员、共享评估、工具或 API Key；管理员可以管理成员与邀请。",
    },
    en: {
      q: "How do I invite teammates to the team?",
      a: "Owners/admins click Invite Member on the Team page, pick a role and validity, and generate an invite link; signing up through it joins this tenant and shares knowledge bases & tools. Codes are single-use and expire on deadline or revoke. Viewers can ask questions, rate answers and manage their own conversations, but cannot modify knowledge bases, share links, members, shared evaluations, tools or API keys; admins manage members and invites.",
    },
  },
  {
    zh: {
      q: "如何调整检索的 TopK 和相关性阈值？",
      a: "问答输入框下方的 TopK 下拉可选择每次召回的分块数量（1~20）；点击「高级」展开相关性阈值（默认跟随服务端 0.50）。「按相关性阈值过滤」默认勾选并把阈值传给后端控制召回；取消勾选会真实以 minScore=0 请求后端召回低分候选（仍受后端向量安全下限约束），适合排查漏召回假阴性。精确观察每个分块得分请用「检索调试」页。",
    },
    en: {
      q: "How do I adjust retrieval TopK and relevance threshold?",
      a: "The TopK dropdown under the composer sets how many chunks each retrieval fetches (1–20); click Advanced to reveal the relevance threshold — lower (0.05–0.15) recalls more, higher (0.3+) is stricter. Use the Retrieval Debug page to inspect exact chunk scores.",
    },
  },
  {
    zh: {
      q: "账号被禁用或忘记密码怎么办？",
      a: "账号被禁用后无法登录，请联系全局管理员在「管理控制台 → 用户管理」中启用或重置密码；重置后会生成一次性临时密码，建议登录后立即修改为自己的密码。",
    },
    en: {
      q: "Account disabled or forgot password?",
      a: "Disabled accounts cannot sign in — ask a global admin to enable it or reset the password in Admin Console → Users; reset generates a one-time temporary password, so change it right after signing in.",
    },
  },
  {
    zh: {
      q: "提问或检索提示「上游模型服务限流」怎么办？",
      a: "平台使用的模型服务存在每分钟请求数（RPM）配额限制，大文档索引期间更容易触发。系统会自动退避重试并切换备用通道；请稍后重试，持续出现请联系管理员检查模型服务配额。",
    },
    en: {
      q: "What does \"upstream model rate-limited\" mean?",
      a: "The model service has a per-minute (RPM) quota, more likely hit during large-document indexing. The system retries with backoff and fails over to backup providers; retry later, and if it persists ask an admin to check the model quota.",
    },
  },
  {
    zh: {
      q: "语义重排（Reranker）是否默认开启？词法兜底有什么区别？",
      a: "当前部署默认未配置外部语义重排模型，检索调试与问答会使用「词法重叠兜底（lexicalFallback）」对候选分块做重排——它依据查询与分块的词项重叠度而非神经网络语义相似度，属于降级模式。管理员可在部署环境配置外部语义重排服务后启用；未配置时界面与首页均会如实标注，不会将词法兜底描述为神经语义重排。向量 + 全文两路混合检索与短编号完整词边界精确召回始终生效。",
    },
    en: {
      q: "Is semantic reranking enabled by default? How does lexical fallback differ?",
      a: "This deployment has no external semantic reranker configured by default, so retrieval debug and chat use lexical overlap fallback (lexicalFallback) to rerank candidates. It scores term overlap rather than neural semantic similarity and is a degraded mode. Admins can enable an external reranker via deployment configuration; until then the UI and landing page label it honestly as lexical fallback, not neural reranking. Two-way vector + full-text hybrid retrieval and exact word-boundary short-code recall remain active.",
    },
  },
  {
    zh: {
      q: "页面提示「云端服务器正在唤醒」或加载较慢是什么原因？",
      a: "托管免费实例在空闲后可能休眠，冷启动唤醒通常约需 2–4 分钟（最长等待约 5 分钟）。登录/找回密码页会自动探测并恢复；请勿重复提交或频繁刷新。当前未配置外部保活，因此不承诺 SLA 或常驻可用性；对可用性有要求时请升级实例或配置保活，并以业务侧健康检查为准。",
    },
    en: {
      q: "Why do I see \"cloud server is waking up\" or slow first loads?",
      a: "Free hosted instances may sleep when idle; a cold start usually takes about 2–4 minutes (up to ~5 minutes). Sign-in and password-recovery pages probe and resume automatically—avoid duplicate submissions or repeated refreshes. No external keep-alive is configured, so no SLA or always-on guarantee is offered; for production availability, upgrade the instance or configure keep-alive and monitor with health checks.",
    },
  },
];

const API_DOC_ZH = [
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
  "| 403 | 无权限 | 确认账号角色与租户归属；只读成员仅可提问、反馈与管理本人会话，写共享资源会返回 403 |",
  "| 404 | 资源不存在 | 确认知识库/会话 ID 属于当前账号 |",
  "| 409 | 冲突 | 知识库或文档重名，请更换名称 |",
  "| 429 | 限流 | 登录失败过多、请求超过每分钟限流或模型 RPM 超限，稍后重试 |",
  "| 503 | 上游模型不可用 | 稍后重试；持续出现请联系管理员检查配额 |",
].join("\n");

const API_DOC_EN = [
  "### Authentication",
  "",
  "Create a key in Profile → API Key, then send it in the `X-API-Key` header for every open endpoint:",
  "",
  "```bash",
  "X-API-Key: nxr_xxxxxxxxxxxxxxxx",
  "```",
  "",
  "> Plaintext keys are shown only once at creation; if a key leaks, revoke it and create a new one immediately.",
  "",
  "### Common endpoints",
  "",
  "| Method | Path | Description |",
  "| --- | --- | --- |",
  "| GET | /api/kb | List knowledge bases |",
  "| GET | /api/kb/{kbId}/documents | List documents and processing status |",
  "| POST | /api/kb/{kbId}/search-debug | Single-query retrieval debug (scores and hits) |",
  "| GET | /api/conversations | List conversations |",
  "| GET | /api/conversations/{id}/messages | Message history and citations |",
  "| POST | /api/chat/stream | SSE streaming Q&A (kbId / question / conversationId) |",
  "",
  "### cURL example",
  "",
  "```bash",
  "curl -X GET https://rag-agent-backend-4045.onrender.com/api/kb \\",
  "  -H \"X-API-Key: nxr_xxxxxxxxxxxxxxxx\"",
  "```",
  "",
  "### Python example",
  "",
  "```python",
  "import requests",
  "",
  "BASE = \"https://rag-agent-backend-4045.onrender.com\"",
  "HEADERS = {\"X-API-Key\": \"nxr_xxxxxxxxxxxxxxxx\"}",
  "",
  "# 1) List knowledge bases",
  "kbs = requests.get(f\"{BASE}/api/kb\", headers=HEADERS, timeout=30).json()",
  "print(kbs[\"data\"])",
  "",
  "# 2) Streaming Q&A",
  "with requests.post(",
  "    f\"{BASE}/api/chat/stream\",",
  "    headers={**HEADERS, \"Content-Type\": \"application/json\"},",
  "    json={\"kbId\": 1, \"question\": \"What is the travel reimbursement limit?\"},",
  "    stream=True,",
  "    timeout=120,",
  ") as resp:",
  "    for line in resp.iter_lines(decode_unicode=True):",
  "        if line:",
  "            print(line)",
  "```",
  "",
  "### Error codes",
  "",
  "| code | Meaning | Recommendation |",
  "| --- | --- | --- |",
  "| 400 | Invalid parameters | Check required fields, file format and size |",
  "| 401 | Not signed in or invalid credentials | Sign in again, or check whether the API key was revoked |",
  "| 403 | Forbidden | Check account role and tenant; viewers cannot write |",
  "| 404 | Resource not found | Confirm the KB/conversation ID belongs to this account |",
  "| 409 | Conflict | Duplicate KB or document name — choose another name |",
  "| 429 | Rate limited | Too many failed logins, per-minute limit exceeded, or model RPM quota hit — retry later |",
  "| 503 | Upstream model unavailable | Retry later; if it persists, ask an admin to check the quota |",
].join("\n");

const QUICK_START = {
  zh: [
    "创建知识库：进入「知识库管理」，点击「新建知识库」（可在高级配置中调整分块参数）。",
    "上传文档：支持 .pdf / .docx / .md / .txt / .csv / .json；单文件 ≤ 10MB 直接上传，10MB–100MB 自动分段续传（中断可继续），支持批量拖拽上传。",
    "等待索引：文档状态从「排队中」流转到「已就绪」后即可检索；大文档会实时显示向量化进度，可随时取消。",
    "开始提问：在「智能问答」页选择知识库并提问，回答附带引用角标可点击溯源。",
    "调试与评估：在「检索调试」页可查看向量/全文/重排得分（未配置外部重排模型时使用词法兜底），标注相关性并沉淀统一口径的 Precision@K / MRR 评估。",
  ],
  en: [
    "Create a knowledge base: open Knowledge Base and click New Knowledge Base (chunk settings are available under advanced options).",
    "Upload documents: supports .pdf / .docx / .md / .txt / .csv / .json; files up to 10MB upload directly, 10MB–100MB use resumable multipart upload, and drag-and-drop batch upload is supported.",
    "Wait for indexing: documents become searchable once they move from Queued to Ready; large documents show live vectorization progress and can be cancelled anytime.",
    "Ask questions: pick a knowledge base on the Chat page and ask; answers include clickable citation badges for traceability.",
    "Debug and evaluate: use Retrieval Debug to inspect hybrid retrieval scores, label relevance and save Precision@K / MRR evaluations.",
  ],
};

const ADMIN_GUIDE = {
  zh: {
    title: "管理控制台（仅全局管理员可见）",
    items: [
      "用量统计与趋势：按时间范围查看用户 / 知识库 / 会话 / 消息 / 检索的新增量，以及点赞 / 点踩反馈计数。",
      "系统健康：数据库连通性、请求失败率、24 小时平均检索耗时，支持手动刷新与自动刷新间隔配置。",
      "阈值与限流：可在线调整相关性阈值与每分钟请求限流，保存后即时生效，无需重启。",
      "用户管理：新建用户、CSV/JSON 批量导入、用户详情与会话治理、角色调整（user / admin）、重置密码（支持自定义或生成一次性临时密码）、启用 / 禁用 / 删除账号并支持导出 CSV；所有敏感操作都会记录在审计日志中。",
      "租户视图：查看每个租户的成员数、知识库 / 文档 / 会话数量与最近活跃时间，支持按关键字搜索与删除整个租户（含数据清理说明）。",
      "数据治理：孤儿数据一键巡检（悬空知识库绑定、孤儿评估与批次、残留上传会话等）并支持幂等清理。",
      "运行通道状态：SMTP 配置与邮件熔断状态（可重置、发送测试邮件）、外部语义重排启用状态与当前模式、云端实例运行时长与休眠说明。",
      "审计日志：记录重置密码、账号启停、知识库删除、邀请管理、成员角色变更、API Key 管理等关键操作，可按动作 / 关键字 / 日期筛选并导出本地时间 CSV。",
    ],
  },
  en: {
    title: "Admin Console (global admins only)",
    items: [
      "Usage stats & trends: check new users / KBs / conversations / messages / traces and like / dislike counts for the selected range.",
      "System health: database connectivity, failure rate and 24h average retrieval latency, with manual refresh and configurable auto-refresh interval.",
      "Threshold & rate limit: adjust the relevance threshold and per-minute request limit online; changes take effect immediately without restart.",
      "User management: create users, CSV/JSON batch import, user detail & conversation governance, role changes (user / admin), password reset (custom or one-time temporary password), enable / disable / delete accounts and CSV export; all sensitive actions are written to the audit log.",
      "Tenant view: inspect member counts, KB / document / conversation volumes and last-active time per tenant, with keyword search and tenant deletion (including data-cleanup notes).",
      "Data governance: one-click orphan data scan (dangling KB bindings, orphan evaluations & batches, leftover upload sessions) with idempotent cleanup.",
      "Runtime channels: SMTP configuration and mail circuit-breaker status (reset + test email), external semantic reranker status and current mode, cloud instance uptime with sleep notice.",
      "Audit logs: records password resets, account status changes, KB deletion, invites, member role changes, API key management and more; filter by action / keyword / date and export CSV with local timestamps.",
    ],
  },
};

const EVAL_GUIDE = {
  zh: {
    title: "检索质量评估方法",
    items: [
      "Precision@K：前 K 条结果中命中期望分块的数量 ÷ K（分母固定为 K，不因少返回或未标满而缩小）。例如 Top-5 命中期望分块 3 条，Precision@5 = 3/5 = 0.60。",
      "MRR（平均倒数排名）：第一条相关结果出现位置的倒数。排第 1 位得 1.0、第 2 位得 0.5、未命中得 0，衡量「正确答案排得靠不靠前」。",
      "沉淀方式：在「检索调试」页执行检索并标注相关性后保存评估；也可在 RAG Traces 表中一键「沉淀」，把线上真实问答转为评估用例（默认把命中分块标注为相关，可复核调整）。",
      "批量回归：在「检索调试」页创建评测批次（问题 | 期望分块 ID），对比不同版本批次的 Precision / MRR 变化，用于验证阈值或模型调整的效果。",
      "阈值影响：服务端相关性阈值（默认 0.50）会过滤低分分块——调高会减少引用但更精准，调低会召回更多但可能引入弱相关引用。",
    ],
  },
  en: {
    title: "Retrieval quality evaluation",
    items: [
      "Precision@K: hits among the top K results divided by K (fixed denominator K). Example: 3 expected chunks hit in Top-5 gives Precision@5 = 3/5 = 0.60.",
      "MRR (Mean Reciprocal Rank): the reciprocal of the first relevant result's rank. Rank 1 scores 1.0, rank 2 scores 0.5, a miss scores 0 — how early the right answer appears.",
      "Saving evaluations: run a search and label relevance in Retrieval Debug, then save the evaluation; or click Save case in RAG Traces to turn a production Q&A into an eval case (hit chunks are pre-labeled relevant and can be reviewed).",
      "Batch regression: create eval batches in Retrieval Debug (question | expected chunk IDs) and compare Precision / MRR across batches to validate threshold or model changes.",
      "Threshold impact: the server-side relevance threshold (default 0.50) filters low-score chunks — higher reduces citations but is stricter; lower recalls more but may include weakly relevant citations.",
    ],
  },
};

const RESET_HELP = {
  zh: {
    title: "忘记密码怎么办",
    steps: [
      "先确认账号未被临时锁定：连续登录失败 5 次会锁定 15 分钟，等待后自动解锁。",
      "若注册时填写了邮箱且平台已配置邮件服务：在登录页点击「忘记密码」，输入用户名或邮箱获取重置链接。",
      "否则请联系团队所有者/管理员在「团队成员」页重置你的登录密码；全局管理员也可在「管理控制台 → 用户管理」中重置（支持自定义密码或生成一次性临时密码）。",
      "通过临时密码或管理员提供的密码登录后，请立即在「个人中心 → 修改密码」改为自己的密码。",
    ],
    mailPrefix: "无法联系管理员时，可发邮件至",
    mailSuffix: "并附上用户名与注册时间。",
  },
  en: {
    title: "Forgot your password?",
    steps: [
      "First check whether the account is temporarily locked: 5 consecutive failed logins lock it for 15 minutes, then it unlocks automatically.",
      "If you registered with an email and platform mail service is available: click Forgot password on the sign-in page and enter your username or email to get a reset link.",
      "Otherwise ask a team owner/admin to reset your password on the Team page; a global admin can also reset it in Admin Console → Users (custom password or one-time temporary password).",
      "After signing in with a temporary or admin-provided password, change it immediately in Profile → Change password.",
    ],
    mailPrefix: "If you cannot reach an admin, email",
    mailSuffix: "with your username and registration time.",
  },
};

export default function PublicHelpPage() {
  // 公开页面：不依赖登录态；主题从 localStorage 初始化并跟随系统
  const [darkMode, setDarkMode] = useState(false);
  const { language, setLanguage, showToast } = useWorkspaceStore();
  const [faqQuery, setFaqQuery] = useState("");
  const [helpfulVotes, setHelpfulVotes] = useState<Record<string, "up" | "down">>({});

  const isEn = language === "en";

  /** P2-10：页面目录（锚点导航），13k 长页不再需要整页滚动找章节 */
  const TOC_SECTIONS = [
    { id: "quick-start", zh: "快速上手", en: "Getting Started" },
    { id: "api", zh: "开放 API 接入", en: "Open API Access" },
    { id: "admin-guide", zh: "管理控制台与检索评估", en: "Admin & Evaluation" },
    { id: "reset-password", zh: "找回密码", en: "Password Recovery" },
    { id: "faq", zh: "常见问题", en: "FAQ" },
    { id: "feedback", zh: "反馈与支持", en: "Feedback & Support" },
  ];

  function scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("nexusrag_help_feedback");
      if (raw) setHelpfulVotes(JSON.parse(raw));
    } catch {
      // 忽略本地反馈记录读取失败
    }
  }, []);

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

  const filteredFaq = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    if (!q) return FAQ;
    return FAQ.filter((item) => {
      const text = isEn ? `${item.en.q} ${item.en.a}` : `${item.zh.q} ${item.zh.a}`;
      return text.toLowerCase().includes(q);
    });
  }, [faqQuery, isEn]);

  function handleHelpfulVote(index: number, vote: "up" | "down") {
    const key = `faq-${index}`;
    const next = { ...helpfulVotes, [key]: vote };
    setHelpfulVotes(next);
    try {
      localStorage.setItem("nexusrag_help_feedback", JSON.stringify(next));
    } catch {
      // 忽略存储失败
    }
    showToast(isEn ? "Thanks for your feedback" : "感谢反馈，我们会持续改进帮助内容", "success");
  }

  const cardBg = darkMode ? "bg-[#1E293B] border-slate-800" : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const pageBg = darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900";
  const headerBg = darkMode ? "bg-[#0F172A]/90 border-slate-800" : "bg-white/90 border-slate-200";

  return (
    <div className={`min-h-screen flex flex-col ${pageBg}`}>
      <header className={`min-h-14 px-4 md:px-6 py-2 border-b backdrop-blur-sm flex flex-wrap items-center justify-between gap-2 shrink-0 sticky top-0 z-10 ${headerBg}`}>
        <div className="flex items-center gap-3">
          <div className="min-w-0">
            <h1 className="text-sm font-semibold flex items-center gap-1.5">
              <CircleHelp className="w-4 h-4 text-[#2563EB]" />
              {isEn ? "Help & Docs" : "帮助与文档"}
            </h1>
            <p className={`text-[11px] ${subtleText}`}>
              {isEn ? "Guide, FAQ and feedback channels" : "使用指南、常见问题与反馈渠道"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 text-[11px]">
            <button
              type="button"
              onClick={() => {
                const next = darkMode ? "light" : "dark";
                localStorage.setItem("nexusrag_theme", next);
                document.documentElement.classList.toggle("dark", next === "dark");
                setDarkMode(next === "dark");
              }}
              className={`px-2 py-1 rounded-lg border transition-colors border-slate-300 dark:border-slate-700 ${subtleText}`}
              aria-label={isEn ? `Switch to ${darkMode ? "light" : "dark"} theme` : `切换到${darkMode ? "浅色" : "深色"}主题`}
              title={isEn ? `Switch to ${darkMode ? "light" : "dark"} theme` : `切换到${darkMode ? "浅色" : "深色"}主题`}
            >
              {isEn ? (darkMode ? "Switch to light" : "Switch to dark") : darkMode ? "切换到浅色主题" : "切换到深色主题"}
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
            {isEn ? "Open Workspace" : "进入工作台"}
          </Link>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 md:p-8 max-w-3xl w-full mx-auto space-y-6">
        {/* P2-10：页面目录锚点导航 */}
        <nav aria-label={isEn ? "Page contents" : "页面目录"} className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ListTree className="w-4 h-4 text-[#2563EB]" />
            {isEn ? "On this page" : "本页目录"}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {TOC_SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => scrollToSection(s.id)}
                className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                  darkMode
                    ? "border-slate-700 text-slate-300 hover:border-[#2563EB] hover:text-[#60A5FA]"
                    : "border-slate-300 text-slate-600 hover:border-[#2563EB] hover:text-[#2563EB]"
                }`}
              >
                {isEn ? s.en : s.zh}
              </button>
            ))}
          </div>
        </nav>

        {/* 快速上手 */}
        <section id="quick-start" className={`p-5 rounded-2xl border space-y-3 ${cardBg} scroll-mt-20`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Rocket className="w-4 h-4 text-[#2563EB]" />
            {isEn ? "Getting Started" : "快速上手"}
          </h2>
          <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
            {(isEn ? QUICK_START.en : QUICK_START.zh).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        {/* API 接入 */}
        <section id="api" className={`p-5 rounded-2xl border space-y-3 ${cardBg} scroll-mt-20`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#2563EB]" />
            {isEn ? "Open API Access" : "开放 API 接入"}
          </h2>
          <p className={`text-[11px] ${subtleText}`}>
            {isEn
              ? "Third-party systems can call platform capabilities with an API key created in Profile → API Key; plaintext is shown only once."
              : "第三方系统可使用 API Key 调用平台能力。密钥在「个人中心 → API Key」创建，明文仅展示一次。"}
          </p>
          <MarkdownView content={isEn ? API_DOC_EN : API_DOC_ZH} />
          {/* MF-8 / 4.5：完整开放 API 文档（Scope 映射、SSE 协议、限流/分页、OpenAPI/Postman、只读在线调试） */}
          <div className="pt-2 border-t border-slate-700/40">
            <OpenApiDocs isEn={isEn} darkMode={darkMode} />
          </div>
        </section>

        {/* 管理控制台与检索评估方法 */}
        <section id="admin-guide" className={`p-5 rounded-2xl border space-y-3 ${cardBg} scroll-mt-20`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#2563EB]" />
            {isEn ? "Admin Console & Retrieval Evaluation" : "管理控制台与检索评估"}
          </h2>
          <div className="text-xs leading-relaxed space-y-3">
            <div>
              <p className="font-medium mb-1">{(isEn ? ADMIN_GUIDE.en : ADMIN_GUIDE.zh).title}</p>
              <ul className="list-disc list-inside space-y-1 opacity-90">
                {(isEn ? ADMIN_GUIDE.en : ADMIN_GUIDE.zh).items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-medium mb-1">{(isEn ? EVAL_GUIDE.en : EVAL_GUIDE.zh).title}</p>
              <ul className="list-disc list-inside space-y-1 opacity-90">
                {(isEn ? EVAL_GUIDE.en : EVAL_GUIDE.zh).items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* 密码找回（登录页「忘记密码」入口锚点） */}
        <section id="reset-password" className={`p-5 rounded-2xl border space-y-2 ${cardBg} scroll-mt-20`}>
          <h2 className="text-sm font-semibold">{(isEn ? RESET_HELP.en : RESET_HELP.zh).title}</h2>
          <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
            {(isEn ? RESET_HELP.en : RESET_HELP.zh).steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
            <li>
              {SUPPORT_EMAIL ? (
                <>
                  {(isEn ? RESET_HELP.en : RESET_HELP.zh).mailPrefix}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="text-[#2563EB] hover:underline mx-0.5">{SUPPORT_EMAIL}</a>
                  {(isEn ? RESET_HELP.en : RESET_HELP.zh).mailSuffix}
                </>
              ) : isEn ? (
                "If no administrator is reachable, use the GitHub Issues channel in Feedback & Support below (do not post sensitive personal data publicly)."
              ) : (
                "若无法联系管理员，可通过下方「反馈与支持」中的 GitHub Issues 渠道反馈（请勿在公开工单中填写敏感个人信息）。"
              )}
            </li>
          </ol>
        </section>

        {/* 常见问题 */}
        <section id="faq" className={`p-5 rounded-2xl border space-y-3 ${cardBg} scroll-mt-20`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#2563EB]" />
              {isEn ? "FAQ" : "常见问题"}
            </h2>
            <div className="relative">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${subtleText}`} />
              <input
                value={faqQuery}
                onChange={(e) => setFaqQuery(e.target.value)}
                placeholder={isEn ? "Search FAQ..." : "搜索常见问题..."}
                aria-label={isEn ? "Search FAQ" : "搜索常见问题"}
                className="w-48 pl-8 pr-2 py-1.5 rounded-lg text-xs bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>
          {filteredFaq.length === 0 ? (
            <p className={`text-xs py-3 text-center ${subtleText}`}>
              {isEn ? `No FAQ matches "${faqQuery.trim()}"` : `没有匹配「${faqQuery.trim()}」的常见问题`}
            </p>
          ) : (
            <div className="space-y-3">
              {filteredFaq.map((item) => {
                const originalIndex = FAQ.indexOf(item);
                const content = isEn ? item.en : item.zh;
                const voteKey = `faq-${originalIndex}`;
                const vote = helpfulVotes[voteKey];
                return (
                  <details
                    key={content.q}
                    className={`p-3 rounded-xl border text-xs ${
                      darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                    }`}
                  >
                    <summary className="font-medium cursor-pointer">{content.q}</summary>
                    <p className={`mt-2 leading-relaxed ${subtleText}`}>{content.a}</p>
                    <div className="mt-2.5 flex items-center gap-2 text-[11px]">
                      <span className={subtleText}>{isEn ? "Was this helpful?" : "这条回答有帮助吗？"}</span>
                      <button
                        type="button"
                        onClick={() => handleHelpfulVote(originalIndex, "up")}
                        aria-label={isEn ? "Helpful" : "有帮助"}
                        className={`px-2 py-0.5 rounded-md border inline-flex items-center gap-1 transition-colors ${
                          vote === "up"
                            ? "border-[#059669] text-[#059669] bg-[#059669]/10"
                            : "border-slate-300 dark:border-slate-700 hover:border-[#059669]"
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" />
                        {isEn ? "Helpful" : "有帮助"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleHelpfulVote(originalIndex, "down")}
                        aria-label={isEn ? "Not helpful" : "没帮助"}
                        className={`px-2 py-0.5 rounded-md border inline-flex items-center gap-1 transition-colors ${
                          vote === "down"
                            ? "border-[#DC2626] text-[#DC2626] bg-[#DC2626]/10"
                            : "border-slate-300 dark:border-slate-700 hover:border-[#DC2626]"
                        }`}
                      >
                        <ThumbsDown className="w-3 h-3" />
                        {isEn ? "Not helpful" : "没帮助"}
                      </button>
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </section>

        {/* 反馈渠道 */}
        <section id="feedback" className={`p-5 rounded-2xl border space-y-2 ${cardBg} scroll-mt-20`}>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#2563EB]" />
            {isEn ? "Feedback & Support" : "反馈与支持"}
          </h2>
          <p className={`text-xs leading-relaxed ${subtleText}`}>
            {isEn
              ? "Found a problem or need a new feature? Reach us through the channel below:"
              : "发现问题或需要新功能，请通过以下渠道反馈："}
          </p>
          <SupportLinks isEn={isEn} />
          <ul className="list-disc list-inside text-xs space-y-1">
            <li className={subtleText}>
              {isEn
                ? "When reporting a platform issue, include the page, timestamp and a screenshot so we can locate it quickly."
                : "平台功能问题请在反馈中附上：操作页面、时间点与问题截图，便于快速定位。"}
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
}
