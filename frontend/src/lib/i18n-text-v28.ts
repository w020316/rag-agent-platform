/**
 * v2.8.0 体验测试修复新增文案的英文翻译：
 * 通用/知识库问答动态文案、知识库加载错误态、分享设置回填提示、只读成员问答权限、
 * 用户名白名单校验、模型通道状态、CSV/审计分列表头等。
 */
export const v28Dict: Record<string, string> = {
  /* ===== 通用问答 / 知识库问答动态文案 ===== */
  "通用智能问答助手": "General-purpose Q&A assistant",
  "当前未选择知识库，将使用通用问答模式直接回答（不检索资料、不标注引用）；在下方选择知识库后可基于企业资料作答。":
    "No knowledge base is selected, so general Q&A mode answers directly (no retrieval, no citations). Select a knowledge base below to answer from company materials.",
  "帮我梳理本周的工作重点": "Help me prioritize this week's work",
  "写一封得体的项目进度同步邮件": "Draft a clear project progress update email",
  "解释一下 RAG 与向量检索的区别": "Explain the difference between RAG and vector search",
  "如何设计一个可扩展的微服务架构": "How to design a scalable microservice architecture",
  "查询知识库名称、已就绪/失败文档数与分块总数": "Query KB name, ready/failed document counts and total chunks",

  /* ===== 知识库列表加载失败错误态 ===== */
  "知识库列表加载失败": "Failed to load knowledge bases",
  "知识库描述（可选）": "Knowledge base description (optional)",
  "无法获取知识库列表，已暂停发送问题（避免把问题静默当作「不使用知识库」提交）。原因：":
    "Cannot fetch the knowledge base list, so sending is paused (to avoid silently sending as \"no knowledge base\"). Reason: ",
  "知识库列表加载失败，请先重试": "Failed to load knowledge bases — retry first",
  "知识库列表加载失败，请先点击「重试」后再发送":
    "Failed to load knowledge bases — click Retry before sending",
  "知识库列表加载失败，请先重试后再发送": "Failed to load knowledge bases — retry before sending",
  "知识库列表加载失败，无法发送": "Failed to load knowledge bases — cannot send",
  "无法获取知识库列表，请重试后再操作（当前并无可确认的空列表结论）。原因：":
    "Cannot fetch the knowledge base list; retry before continuing (an empty list cannot be confirmed). Reason: ",

  /* ===== 分享设置回填 / 部分提交 ===== */
  "分享有效期": "Share expiry",
  "当前为永久有效（保持不变则不提交修改）": "Currently never expires (unchanged unless edited)",
  "访问密码（留空表示不修改）": "Access password (leave blank to keep unchanged)",
  "已设置密码，留空表示不修改": "Password already set — leave blank to keep it",
  "已设置访问密码；留空表示继续使用原密码，填写新密码才会覆盖":
    "An access password is set; leave blank to keep the current one, or enter a new one to replace it",
  "分享设置未改动，已复制当前分享链接": "Share settings unchanged — current link copied",
  "分享设置未改动，请手动复制分享链接": "Share settings unchanged — copy the link manually",
  "当前到期时间：": "Current expiry: ",
  "（保持不变则不提交修改）": " (unchanged unless edited)",

  /* ===== 只读成员（VIEWER）可问答 ===== */
  "只读成员（VIEWER）：可正常提问、检索与查看引用，但无法提交反馈、修改知识库/成员或分享设置。":
    "Read-only member (VIEWER): you can ask questions, run retrieval and view citations, but cannot submit feedback or change KBs/members/share settings.",
  "只读成员（VIEWER）模式：可正常提问、检索与查看知识库/历史会话/引用；无法修改知识库、成员或分享设置。":
    "Read-only member (VIEWER) mode: you can ask questions, run retrieval and view KBs/history/citations; editing KBs, members or shares is disabled.",

  /* ===== 用户名白名单 ===== */
  "用户名仅支持中英文、数字、下划线、点与短横线（2-32 个字符），不能包含空格或特殊字符":
    "Username may only contain letters, digits, CJK, underscore, dot and hyphen (2–32 chars); no spaces or special characters",
  "2-32 个字符（中英文、数字、_ . -）": "2–32 chars (letters, digits, CJK, _ . -)",
  "已填入邀请码，提交后将校验；校验通过即加入对应团队。":
    "Invite code filled in — it will be verified on submit and joins the team when valid.",
  "已填入邀请码": "Invite code filled in",
  "，提交后将校验；校验通过即加入对应团队。": " — verified on submit; joins the team when valid.",

  /* ===== 模型通道状态（调试页） ===== */
  "模型通道状态": "Model provider status",
  "通道状态暂不可用（不影响检索与问答）：": "Provider status unavailable (retrieval and Q&A are unaffected): ",
  "正在加载模型通道状态...": "Loading model provider status...",
  "暂无模型通道信息": "No model provider info",
  "冷却中": "Cooling",
  "不可用": "Unavailable",
  "主通道": "Primary",
  "备用通道": "Fallback",
  "冷却剩余": "Cooldown",
  "基线批次": "Baseline batch",
  "对比批次": "Compare batch",
  "重试": "Retry",

  /* ===== 审计日志分列 ===== */
  "动作": "Action",
  "详情": "Detail",
  "时间": "Time",

  /* ===== 相关性阈值默认值 0.50 文案 ===== */
  "TopK：每次检索召回的分块数量。召回后仍会按服务端相关性阈值（默认 0.50）过滤，低分块会被丢弃，因此实际引用数可能少于 TopK；可在「检索调试」页查看每个分块的得分":
    "TopK: chunks fetched per retrieval. The server threshold (default 0.50) still filters results, so citations may be fewer than TopK; inspect per-chunk scores on the Debug page",
  "开启后按本次提问的相关性阈值过滤引用来源：优先使用「高级」中自定义的阈值，否则使用服务端默认阈值（当前约 0.50）":
    "Filter citations by the threshold set for this question: the custom value in \"Advanced\" takes priority, otherwise the server default applies (currently about 0.50).",
  "阈值影响：服务端相关性阈值（默认 0.50）会过滤低分分块——调高会减少引用但更精准，调低会召回更多但可能引入弱相关引用。":
    "Threshold effect: the server threshold (default 0.50) filters low-score chunks — higher means fewer but tighter citations, lower means more recall with weak hits.",
};
