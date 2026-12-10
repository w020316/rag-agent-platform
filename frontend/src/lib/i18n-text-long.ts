/**
 * 长句翻译字典：FAQ 答案、公告条目、引导说明等（与 i18n-text.ts 合并使用）。
 */
export const longDict: Record<string, string> = {
  "账号被禁用后无法登录，请联系全局管理员在「管理控制台 → 用户管理」中启用或重置密码；重置后会生成一次性临时密码，建议登录后立即修改为自己的密码。":
    "Disabled accounts can't sign in — ask a global admin to enable or reset it in \"Admin Console → Users\"; a one-time temp password is generated, change it right after signing in.",
  "当前已覆盖导航与登录界面；业务页文案将逐步补全英文。":
    "Currently covers navigation and login; business page copy is being translated progressively.",
  "调用平台接口":
    "call platform endpoints",
  "（如 /api/kb、/api/conversations、/api/chat/stream）。明文密钥仅在创建时展示一次，请妥善保存。":
    "(e.g. /api/kb, /api/conversations, /api/chat/stream). Plaintext is shown only once — store it safely.",
  "如何调整检索的 TopK 和相关性阈值？":
    "How do I adjust retrieval TopK and relevance threshold?",
  "问答输入框下方的 TopK 下拉可选择每次召回的分块数量（1~20）；点击「高级」展开相关性阈值，调低（0.05~0.15）更容易召回、调高（0.3 以上）更严格。想要精确观察每个分块的得分，请使用「检索调试」页。":
    "The TopK dropdown under the composer sets how many chunks each retrieval fetches (1–20); click \"Advanced\" to reveal the relevance threshold — lower (0.05–0.15) recalls more, higher (0.3+) is stricter. Use the Retrieval Debug page to inspect exact chunk scores.",
  "如何注册自定义 MCP 工具？":
    "How do I register a custom MCP tool?",
  "在「MCP 工具」页点击「注册新工具」，填写工具名称（字母/数字/下划线）、功能描述、接口 URL 与参数 Schema（JSON Schema 格式，可选但强烈建议）。注册后工具卡片支持编辑（名称不可改）、启用/禁用、试运行与删除；只有启用状态的工具才会被 Agent 在对话中调用。":
    "On the \"MCP Tools\" page click \"Register New Tool\", then fill in the tool name (letters/digits/underscore), description, endpoint URL and parameter Schema (JSON Schema format — optional but strongly recommended). Tool cards support edit (name is immutable), enable/disable, test-run and delete; only enabled tools are callable by the Agent.",
  "为什么我的提问显示「未命中知识库」？":
    "Why does my question show \"no hit in the knowledge base\"?",
  "请确认：1) 已在输入框下方选择了知识库；2) 知识库中已有文档且状态为「已就绪」；3) 问题与文档内容相关。系统设置了相关性阈值，与文档无关的问题会拒答而非硬引。":
    "Please confirm: 1) a knowledge base is selected under the composer; 2) it has documents with \"Ready\" status; 3) the question is related to the content. A relevance threshold makes off-topic questions refuse to answer rather than fabricate citations.",
  "上传文档后一直显示「排队中/处理中」？":
    "Why is a document stuck in \"Queued/Processing\"?",
  "文档解析、切片、向量化需要时间，取决于文件大小与后端负载（冷启动时更慢）。大文档向量化期间会实时显示已完成的分片数，也可以点击「取消」中止处理；若长时间无进展或显示「失败」，可点击文档行的重建索引按钮重试。":
    "Parsing, chunking and vectorizing take time depending on file size and backend load (slower during cold start). Large documents show completed chunk counts live, and you can click \"Cancel\" to abort; if stuck for long or \"Failed\", use the row's rebuild-index button to retry.",
  "登录失败次数限制是什么？":
    "What is the login attempt limit?",
  "连续登录失败 5 次将临时锁定 15 分钟，锁定结束后可自动重试。忘记密码可联系管理员在「管理控制台」重置。":
    "5 consecutive failures lock the account for 15 minutes; it unlocks automatically. Forgot password? Ask an admin to reset it in the Admin Console.",
  "如何让外部系统调用平台能力？":
    "How can external systems call the platform?",
  "在「个人中心 → API Key」创建密钥，第三方以请求头 X-API-Key: nxr_... 调用开放接口，例如 GET /api/kb（知识库列表）、POST /api/chat/stream（流式问答）。明文密钥仅创建时展示一次。":
    "Create a key in \"Profile → API Key\"; third parties call open endpoints with header X-API-Key: nxr_..., e.g. GET /api/kb (list KBs) or POST /api/chat/stream (streaming Q&A). Plaintext is shown only once at creation.",
  "MCP 工具调用失败怎么办？":
    "What if an MCP tool call fails?",
  "在「MCP 工具」页点击工具卡片的试运行按钮做健康检查，试运行参数会按「参数 Schema」自动生成示例值，可编辑后重跑；结果面板会展示完整响应、耗时与状态。常见原因：端点需要鉴权（请在工具的进阶配置里添加 Authorization 等请求头）、目标服务限流、超时时间过短。注册工具时建议填写参数 Schema（JSON Schema 格式），这样 Agent 在对话中能准确构造调用参数。":
    "Click the test-run button on a tool card for a health check; params are pre-filled from the Parameter Schema and editable before re-running; the result panel shows the full response, latency and status. Common causes: endpoint requires auth (add Authorization headers in advanced config), target service rate limits, or too-short timeout. Fill the Parameter Schema (JSON Schema) at registration so the Agent can construct call args accurately.",
  "如何邀请同事加入团队？":
    "How do I invite teammates to the team?",
  "团队所有者或管理员在「团队成员」页点击「邀请成员」，选择角色与有效期后生成邀请链接；对方通过链接注册即自动加入当前租户，共享知识库与工具。邀请码一次性使用，过期或撤销后立即失效。只读成员可以查看内容但不能创建或修改数据；管理员可以管理成员与邀请。":
    "Owners/admins click \"Invite Member\" on the Team page, pick a role and validity, and generate an invite link; signing up through it joins this tenant and shares KBs & tools. Codes are single-use and expire on deadline or revoke. Viewers can read but not write; admins manage members and invites.",
  "引用角标和「参考来源」是什么关系？":
    "How do citation badges relate to \"References\"?",
  "回答正文的 [1]、[2] 角标对应下方「参考来源」列表，点击可查看引用原文。若本次回答没有引用知识库内容，页面会明确提示「仅供参考」。":
    "Badges [1], [2] in the answer map to the References list below — click to view the cited source text. Answers that didn't use KB content are clearly marked \"for reference only\".",
  "账号被禁用或忘记密码怎么办？":
    "Account disabled or forgot password?",
  "提问或检索提示「上游模型服务限流」怎么办？":
    "What does \"upstream model rate-limited\" mean?",
  "平台使用的模型服务存在每分钟请求数（RPM）配额限制，大文档索引期间更容易触发。请稍等约 1 分钟后重试；持续出现请联系管理员检查模型服务配额。":
    "The model service has a per-minute (RPM) quota, more likely hit during large-document indexing. Wait about a minute and retry; if it persists, ask an admin to check the model service quota.",
  "帮助：新增 MCP 工具注册流程与检索参数调整说明":
    "Help: added MCP tool registration and retrieval parameter guides",
  "团队：邀请成员新增「使用步骤」说明；成员未填写邮箱时悬停给出补充指引":
    "Team: invite dialog adds usage steps; hover hint when a member's email is missing",
  "个人中心：修改密码新增逐项行内校验（原密码 / 新密码规则 / 两次确认一致），不再静默无响应":
    "Profile: password change adds per-field inline validation (current password / rules / confirmation match) — no more silent no-ops",
  "问答：TopK 新增 Top-3 / Top-5 档位；新增「高级」参数区，可按需调整本次提问的相关性阈值":
    "Chat: TopK adds Top-3 / Top-5 options; new \"Advanced\" panel to adjust the relevance threshold per question",
  "知识库：创建时名称为空立即提示并红框标注":
    "KB: instant inline error and red border when creating with an empty name",
  "登录：密码规则提示统一，明确注册账号为 6 位以上字母+数字":
    "Login: unified password rule hint — registered accounts use 6+ chars with letters and digits",
  "选择角色与有效期后点击「生成邀请码」；":
    "Pick a role and validity period, then click \"Generate Invite Code\";",
  "复制生成的邀请链接，通过任意渠道（微信 / 邮件等）发给同事（平台暂不支持站内邮件直发）；":
    "Copy the generated invite link and send it via any channel (WeChat/email, etc.);",
  "同事打开链接进入注册页，邀请码自动带入，设置用户名密码后即自动加入团队并共享知识库与工具。":
    "Your colleague opens the link — the code auto-fills the sign-up page, and they join the team with shared KBs & tools by setting a username and password.",
};
