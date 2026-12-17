/**
 * v2.7.0 体验测试修复新增文案的英文翻译：
 * 统一「分块 / 分段」术语、多轮追问改写提示、重置链接预校验、注册租户说明、分享页引用预览与残留文案补齐。
 */
export const v27Dict: Record<string, string> = {
  /* ===== 术语统一：分块 / 分段 ===== */
  "分段上传完成，正在合并并解析...": "Parts uploaded, merging & parsing...",
  "」分段上传失败：": "\" part upload failed: ",
  "加载分块失败": "Failed to load chunks",
  "分块中": "Chunking",
  "正在加载分块…": "Loading chunks…",
  "分块加载中": "Loading chunks",
  "暂无分块内容": "No chunk content",
  "创建知识库并上传多格式文档，自动分块并构建向量索引": "Create a KB and upload multi-format docs; auto chunking & vector index",
  "分块越大上下文越完整但检索粒度变粗；重叠可减少语义切断。上传文档后按此配置分块。":
    "Bigger chunks = fuller context but coarser retrieval; overlap reduces semantic cuts. Applies to new uploads.",
  "支持 .pdf / .docx / .md / .txt / .csv / .json · 单文件 ≤ 10MB（更大文件自动分段续传，≤ 100MB）":
    "Supports .pdf / .docx / .md / .txt / .csv / .json · ≤10MB per file (larger files resumable in parts, ≤100MB)",
  "暂无文档，上传后将自动分块并构建向量索引": "No documents yet — uploads are chunked and indexed automatically",
  "修改仅对之后上传的文档与「重建索引」生效；已有文档如需按新参数分块，请在文档列表点击重建索引。":
    "Changes apply to later uploads and \"Rebuild index\"; to re-chunk existing documents with the new params, click Rebuild index in the document list.",
  "文档解析、分块、向量化需要时间，取决于文件大小与后端负载（冷启动时更慢）。大文档向量化期间会实时显示已完成的分块数，也可以点击「取消」中止处理；若长时间无进展或显示「失败」，可点击文档行的重建索引按钮重试。":
    "Parsing, chunking and vectorizing take time depending on file size and backend load (slower during cold start). Large documents show completed chunk counts live, and you can \"Cancel\" anytime; if stuck or \"Failed\", use the row's rebuild-index button.",
  "上传文档：支持 .pdf / .docx / .md / .txt / .csv / .json；单文件 ≤ 10MB 直接上传，10MB–100MB 自动分段续传（中断可继续），支持批量拖拽上传。":
    "Upload: .pdf / .docx / .md / .txt / .csv / .json; files ≤10MB upload directly, 10MB–100MB are sent in resumable parts, batch drag-and-drop supported.",
  "基于 Spring AI + pgvector 混合检索与 Tool Calling 的零成本企业级 RAG 平台":
    "A zero-cost enterprise RAG platform built on Spring AI, pgvector hybrid retrieval and Tool Calling",

  /* ===== 重置密码链接预校验 ===== */
  "正在验证重置链接...": "Verifying reset link...",
  "重置链接已被使用，请重新发起找回": "This reset link has already been used — please request a new one.",
  "重置链接已过期（有效期 30 分钟），请重新发起找回": "This reset link has expired (valid for 30 minutes) — please request a new one.",
  "重置链接无效，请重新发起找回": "This reset link is invalid — please request a new one.",

  /* ===== 注册 / 团队 / 知识库 / 会话新提示 ===== */
  "未填写邀请码时将为你创建独立的个人租户，你将成为该租户的所有者；如需加入已有团队，请填写团队邀请码。":
    "Without an invite code, a personal tenant will be created for you and you will own it. To join an existing team, enter the team invite code.",
  "知识库名称不能为空": "Knowledge base name cannot be empty",
  "对话已重命名": "Conversation renamed",
  "对话已删除": "Conversation deleted",
  "同步会话知识库失败，已恢复原选择": "Failed to sync the conversation's knowledge base; reverted to the previous selection",
  "重新生成响应超时，已保留原回答": "Regeneration timed out; kept the original answer",
  "响应超时（90 秒未收到新内容），请点击重试": "Response timed out (no new content for 90s) — click to retry",
  "访问密码需为 4-32 位字符": "Access password must be 4–32 characters",
  "加载分享列表失败": "Failed to load shares",
  "赞": "Like",
  "踩": "Dislike",
  "过滤依据：优先使用本次提问自定义的相关性阈值，未自定义时使用服务端默认阈值":
    "Filter basis: the threshold customized for this question takes priority; otherwise the server default applies",
  "自定义": "Custom",
  "服务端": "Server",
  "开启后按本次提问的相关性阈值过滤引用来源：优先使用「高级」中自定义的阈值，否则使用服务端默认阈值（当前约 0.20）":
    "Filter citations by the threshold set for this question: the custom value in \"Advanced\" takes priority, otherwise the server default applies (currently about 0.20).",

  /* ===== 检索调试 ===== */
  "由模型供应商返回的 Token 统计；未上报时显示 -": "Token usage reported by the model provider; shows - when not reported",
  "模型未上报 Token 用量": "Token usage not reported by the model",
  "模型未上报 Token 用量，无法统计": "Token usage not reported by the model; unavailable",

  /* ===== 管理台残留 ===== */
  "退出团队": "Leave team",
  "租户": "Tenant",
  "邀请码": "Invite code",
  "配置": "Config",

  /* ===== 全局 / 加载 / 错误页 ===== */
  "正在加载工作区...": "Loading workspace...",
  "页面出现异常": "Something went wrong",
  "发生未知错误，请重试或刷新页面。": "An unexpected error occurred. Please retry or refresh the page.",
  "网络请求失败，请检查网络连接或稍后重试": "Network request failed; check your connection or try again later",

  /* ===== Markdown 代码复制 ===== */
  "已复制代码块": "Code copied",
  "复制失败": "Copy failed",
  "复制失败，请手动选中代码复制": "Copy failed — select and copy the code manually",
  "复制代码块内容": "Copy code block",
  "已复制 ✓": "Copied ✓",

  /* ===== 侧栏 ===== */
  "请输入文件夹名称": "Enter a folder name",
  "文件夹名称不能超过 32 个字符": "Folder name cannot exceed 32 characters",
  "重命名文件夹失败": "Failed to rename folder",
  "对话标题不能为空": "Conversation title cannot be empty",
  "重命名文件夹": "Rename folder",
  "文件夹名称（最多 32 字）": "Folder name (up to 32 chars)",
  "新的文件夹名称（最多 32 字）": "New folder name (up to 32 chars)",
  "聚焦会话搜索": "Focus conversation search",
  "新建对话": "New conversation",
  "发送消息": "Send message",
  "输入框换行": "New line in input",
  "快捷键说明": "Keyboard shortcuts",

  /* ===== 帮助页 ===== */
  "感谢反馈，我们会持续改进帮助内容": "Thanks for your feedback — we'll keep improving the help content",
  "切换到浅色主题": "Switch to light theme",
  "切换到深色主题": "Switch to dark theme",
  "搜索常见问题...": "Search FAQs...",
  "搜索常见问题": "Search FAQs",
  "这条回答有帮助吗？": "Was this answer helpful?",
  "有帮助": "Helpful",
  "没帮助": "Not helpful",
  "| 429 | 限流 | 登录失败过多、请求超过每分钟限流或模型 RPM 超限，稍后重试 |":
    "| 429 | Rate limited | Too many failed logins, per-minute request limit exceeded, or model RPM limit reached — retry later |",
  "系统健康：数据库连通性、请求失败率、24 小时平均检索耗时，支持手动刷新与自动刷新间隔配置。":
    "System health: DB connectivity, request failure rate, 24h average retrieval latency; manual refresh and auto-refresh interval settings.",
  "用户管理：角色调整（user / admin）、重置密码（支持自定义或生成一次性临时密码）、启用 / 禁用 / 删除账号并支持导出 CSV；所有敏感操作都会记录在审计日志中。":
    "Users: role changes (user/admin), password reset (custom or one-time temp password), enable/disable/delete and CSV export; every sensitive action is audit-logged.",
  "审计日志：记录重置密码、账号启停、知识库删除、邀请管理、成员角色变更等关键操作，可按动作 / 关键字筛选并导出本地时间 CSV。":
    "Audit log: records password resets, account enable/disable, KB deletions, invite management, role changes and more; filter by action/keyword and export CSV in local time.",
  "Precision@K：在标注过的检索结果中，判断为相关的比例。例如 Top-5 中标注 4 条且 3 条相关，Precision@5 = 3/4 = 0.75，衡量「返回的结果有多少是靠谱的」。":
    "Precision@K: fraction of annotated results judged relevant. E.g. 4 annotated in Top-5 with 3 relevant → Precision@5 = 3/4 = 0.75; measures how trustworthy the results are.",
  "MRR（平均倒数排名）：第一条相关结果出现位置的倒数。排第 1 位得 1.0、第 2 位得 0.5、未命中得 0，衡量「正确答案排得靠不靠前」。":
    "MRR (mean reciprocal rank): reciprocal of the first relevant result's position — rank 1 scores 1.0, rank 2 scores 0.5, a miss scores 0; measures how high the right answer is ranked.",
  "否则请联系团队所有者/管理员在「团队成员」页重置你的登录密码；全局管理员也可在「管理控制台 → 用户管理」中重置（支持自定义密码或生成一次性临时密码）。":
    "Otherwise ask your team owner/admin to reset your password on the Team page; a global admin can also reset it under Admin Console → Users (custom password or one-time temp password).",

  /* ===== 法律页 ===== */
  "隐私政策": "Privacy Policy",
  "服务条款": "Terms of Service",
  "隐私政策与服务条款": "Privacy Policy & Terms of Service",
  "数据如何被使用，以及使用平台的基本约定": "How your data is used and the ground rules for using the platform",
  "更新日期：2026-12-10": "Updated: 2026-12-10",
  "我们仅收集提供服务所必需的信息：账号用户名、加密后的密码、可选邮箱、你上传的文档与对话内容，以及用于排障的调用日志（RAG Traces）。":
    "We only collect information necessary to provide the service: username, hashed password, optional email, documents and conversations you upload, and call logs (RAG Traces) used for troubleshooting.",
  "数据按租户隔离，仅用于当前租户的检索与问答，不用于模型训练，也不向无关第三方共享。":
    "Data is isolated per tenant and used only for that tenant's retrieval and Q&A; it is never used for model training or shared with unrelated third parties.",
  "上传的文档与对话可由你或团队管理员在平台内随时删除；注销账号时，平台会清理你的个人数据（团队共享数据按团队规则处理）。":
    "Documents and conversations you upload can be deleted anytime by you or a team admin; when an account is deleted, your personal data is removed (team-shared data follows team rules).",
  "分享链接由你主动开启，任何获得链接的人均可免登录只读查看对应会话；请勿公开包含敏感信息的链接，取消分享后链接立即失效。":
    "Share links are enabled only by you; anyone with the link can view that conversation read-only without signing in. Do not publish links containing sensitive information — revoking a share invalidates the link immediately.",
  "如需查询、更正或删除个人信息，或对数据处理有疑问，请邮件联系 support@nexusrag.app。":
    "To access, correct or delete personal data, or if you have questions about data processing, email support@nexusrag.app.",
  "本平台提供知识库入库、混合检索、问答与相关运维能力，按现状提供；免费实例可能存在冷启动与模型服务限流，请合理安排使用。":
    "The platform provides knowledge-base ingestion, hybrid retrieval, Q&A and related operations on an as-is basis; free instances may experience cold starts and model rate limits — please plan usage accordingly.",
  "你应保证上传内容合法合规，不包含违反法律法规或侵犯第三方权益的信息；因上传内容产生的责任由上传者承担。":
    "You are responsible for ensuring uploaded content is lawful and does not violate laws or third-party rights; liability arising from uploaded content rests with the uploader.",
  "账号与 API Key 仅限本人或本团队使用，请妥善保管；如发现泄露，请立即修改密码或吊销密钥。":
    "Accounts and API keys are for your own or your team's use only — keep them safe; if leaked, change your password or revoke the key immediately.",
  "平台可能为改进体验调整功能与界面，并在版本公告中说明用户可见变化；涉及数据处理的重大变更将另行提示。":
    "The platform may adjust features and UI to improve the experience and notes user-visible changes in release notes; major changes to data processing will be announced separately.",
  "运营主体与备案信息如需核验，请通过 support@nexusrag.app 联系。":
    "To verify the operator or filing information, contact support@nexusrag.app.",

  /* ===== 落地页 ===== */
  "多租户知识库": "Multi-tenant knowledge bases",
  "按租户隔离的知识库与文档管理，支持 md / txt / pdf / docx / csv / json 多格式解析与自动分块，大文件自动分段续传。":
    "Tenant-isolated knowledge bases and documents; md / txt / pdf / docx / csv / json parsing with automatic chunking and resumable part uploads for large files.",
  "向量检索 + 全文检索 + 重排三路融合，内置相关性阈值，未命中时不会硬塞无关引用。":
    "Vector, full-text and rerank fusion with a built-in relevance threshold — no forced citations when nothing matches.",
  "带引用的问答": "Q&A with citations",
  "SSE 流式输出，回答中的 [n] 角标可点击溯源到原始分块，支持多轮上下文与历史会话。":
    "SSE streaming output; [n] citation badges link back to source chunks; multi-turn context and history supported.",
  "内置时间、知识库统计工具，并支持注册外部 MCP 工具，按租户隔离、可试运行与启停。":
    "Built-in time and KB stats tools plus external MCP tool registration — tenant-isolated, dry-run and toggleable.",
  "检索调试与评测": "Retrieval debugging & evaluation",
  "单点检索可视化得分，阈值与混合权重可调；支持相关性标注、Precision@K 与 MRR 沉淀。":
    "Visualize per-query scores; tune threshold and hybrid weights; annotate relevance and track Precision@K & MRR.",
  "权限与开放能力": "Access control & open APIs",
  "JWT / httpOnly Cookie 双通道鉴权，管理员控制台与开放 API Key，支持第三方以 X-API-Key 接入。":
    "JWT / httpOnly Cookie dual auth, admin console and open API keys — integrate via X-API-Key.",
  "创建知识库": "Create a KB",
  "按业务域建立独立知识库，配置分块大小与重叠。": "Set up a KB per business domain and configure chunk size and overlap.",
  "上传文档": "Upload documents",
  "上传后自动解析、分块并构建向量索引，进度实时可见。":
    "Uploads are parsed, chunked and vector-indexed automatically with live progress.",
  "检索调试": "Debug retrieval",
  "用真实问题验证召回效果，调阈值与权重并沉淀评测。":
    "Validate recall with real questions, tune thresholds and weights, and save evaluations.",
  "接入使用": "Integrate & use",
  "在问答工作台使用，或通过开放 API Key 集成到业务系统。":
    "Use it in the chat workspace, or integrate with business systems via API keys.",
  "平台能力": "Capabilities",
  "使用流程": "Workflow",
  "可检索、可追溯、可评测": "searchable, traceable, evaluable",
  "覆盖知识入库、检索、问答与运维的完整链路": "End-to-end coverage from ingestion to retrieval, Q&A and operations",
  "四步跑通业务链路": "Get up and running in four steps",
  "从空知识库到可被业务系统调用的问答服务": "From an empty KB to a Q&A service your systems can call",
  "统一接入层": "Unified access layer",
  "检索与生成层": "Retrieval & generation layer",
  "数据与观测层": "Data & observability layer",
  "© 2026 NexusRAG · 企业级知识库问答工作台": "© 2026 NexusRAG · Enterprise Knowledge Base Q&A Workspace",
  "数据按租户隔离，仅用于本租户检索，不用于模型训练":
    "Data is tenant-isolated, used only for this tenant's retrieval, never for model training",
  "登录": "Sign in",
  "注册": "Sign up",
};
