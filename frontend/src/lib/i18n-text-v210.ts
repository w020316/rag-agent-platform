/**
 * v2.10.0 体验测试修复增量词条（由 i18n 负责人统一维护）
 * 通过 i18n-text.ts 末尾 `...v210Dict` 合并，优先级高于 long/v26–v29，可覆盖旧词条中的术语不一致。
 */
export const v210Dict: Record<string, string> = {
  /* ===== P1-04：版本横幅与 CHANGELOG_VERSION(v2.10.0) 一致 ===== */
  "已更新至 v2.10.0：API Key 最小权限、只读成员、评测口径统一与界面优化":
    "Updated to v2.10.0: least-privilege API keys, read-only viewers, unified evaluation metrics and UI polish",

  /* ===== P0-02：登录页冷启动等待态 ===== */
  "等待 75 秒后将自动转入自动重试模式（可随时取消）；您也可以现在直接取消等待。":
    "After 75 seconds this switches to an auto-retry mode (cancel available); you may also cancel now.",

  /* ===== 聊天操作与工具计数（P2-3） ===== */
  "复制": "Copy",
  "重新生成": "Regenerate",
  "赞": "Like",
  "踩": "Dislike",
  "点赞": "Like",
  "点踩": "Dislike",
  "已赞": "Liked",
  "已踩": "Disliked",
  "取消点赞": "Unlike",
  "取消点踩": "Remove dislike",
  "点赞该回答": "Like this answer",
  "点踩该回答": "Dislike this answer",
  "复制回答": "Copy answer",
  "已复制": "Copied",
  "个工具可用": "tools available",
  "点击查看可用工具，并可按会话临时启用/禁用": "View available tools and temporarily enable/disable them for this chat",

  /* ===== 知识库文档列表与计数 ===== */
  "文档列表": "Document List",
  "知识库名称（必填）": "Knowledge base name (required, max 128 chars)",

  /* ===== 团队与成员角色 ===== */
  "成员": "Members",
  "有效邀请": "Active invites",
  "成员（可读写）": "Member (read-write)",
  "所有者": "Owner",
  "只读成员": "Viewer",

  /* ===== 个人中心 / 密码说明（P2-3 & P2-2 新旧句兼容） ===== */
  "密码要求：": "Password rule: ",
  "密码需为 6~128 个字符，且同时包含字母和数字": "6–128 characters, including both letters and digits",
  "修改成功后当前登录状态保持有效。": "You stay signed in on this device after changing.",
  "修改成功后当前登录状态保持有效": "You stay signed in on this device after changing",
  "修改成功后其他设备会话将被注销。": "Sessions on other devices are signed out after changing.",
  "修改成功后其他设备需重新登录。": "Other devices will need to sign in again after changing.",
  "修改成功后除当前设备外的其他会话将失效。": "All sessions except this device are signed out after changing.",
  "密码要求：密码需为 6~128 个字符，且同时包含字母和数字；修改成功后当前登录状态保持有效。":
    "Password rule: 6–128 characters, including both letters and digits. You stay signed in on this device after changing.",
  "当前设备": " (This device)",

  /* ===== 管理控制台混排与运行状态（P2-3 & 4.2） ===== */
  "lexicalFallback（词法重叠兜底）": "Lexical fallback (no external reranker)",
  "external（cross-encoder 语义重排）": "External (cross-encoder semantic rerank)",
  "免费实例可能休眠，未配置外部保活时不保证常驻": "Free instances may sleep; without external keep-alive, always-on availability is not guaranteed.",
  "未配置（邀请/找回邮件无法发出，请用复制链接方式）": "Not configured (invite/recovery emails cannot be sent; copy links instead)",
  "已配置": "Configured",
  "未配置": "Not configured",
  "后端未配置 SMTP，点击可查看服务端返回的具体原因": "SMTP is not configured on the server; click to view the server response",
  "向管理员邮箱发送测试邮件": "Send a test email to the admin address",
  "重排引擎": "Rerank engine",

  /* ===== 4.3 术语与检索口径统一（向量 + 全文两路混合检索） ===== */
  "分块知识库 ID": "Knowledge base ID",
  "绑定知识库 ID": "Bound knowledge base ID",
  "仅展示会话标题、绑定知识库 ID、消息条数与创建时间等元数据，不读取消息正文；仅覆盖您所属租户下的会话。删除操作会记录操作审计日志。":
    "Only metadata such as conversation title, bound knowledge base ID, message count and creation time is shown — message bodies are never read. Only conversations in your tenant are covered. Deletions are audit-logged.",
  "页面加载中，请稍候…": "Loading the page, please wait…",
  "正在初始化表单，加载完成前暂不可输入，避免内容丢失…": "Initializing the form — input is disabled until ready to avoid losing what you type…",
  "仅展示会话标题、分块知识库 ID、消息条数与创建时间等元数据，不读取消息正文；仅覆盖您所属租户下的会话。删除操作会记录操作审计日志。":
    "Only metadata such as conversation title, knowledge base ID, message count and creation time is shown — message bodies are never read. Only conversations in your tenant are covered. Deletions are audit-logged.",
  "仅展示会话标题、知识库 ID、消息条数与创建时间等元数据，不读取消息正文；仅覆盖您所属租户下的会话。删除操作会记录操作审计日志。":
    "Only metadata such as conversation title, knowledge base ID, message count and creation time is shown — message bodies are never read. Only conversations in your tenant are covered. Deletions are audit-logged.",
  "向量 + 全文混合检索": "Vector + full-text hybrid retrieval",
  "向量 + 全文两路混合检索": "Two-way hybrid retrieval (vector + full-text)",
  "混合检索": "Hybrid retrieval",
  "调试与评估：在「检索调试」页可查看三路检索得分、标注相关性并沉淀 Precision@K / MRR 评估。":
    "Debug & eval: inspect vector + full-text hybrid retrieval scores, label relevance, and distill Precision@K / MRR evaluations.",
  "调试与评估：在「检索调试」页可查看向量 + 全文两路混合检索得分、标注相关性并沉淀 Precision@K / MRR 评估。":
    "Debug & eval: inspect vector + full-text hybrid retrieval scores, label relevance, and distill Precision@K / MRR evaluations.",
  "帮助与首页文案对齐三路检索、上传大小限制与密码找回路径；未登录访问统一跳转并保留返回路径；API 401/403 返回 JSON 错误体；健康检查异常返回 503":
    "Aligned help and landing copy with two-way vector + full-text hybrid retrieval, upload size limits and password recovery; unauthenticated visits redirect preserving return path; API 401/403 return JSON errors; health check returns 503 on failure.",
  "帮助与首页文案对齐向量 + 全文混合检索、上传大小限制与密码找回路径；未登录访问统一跳转并保留返回路径；API 401/403 返回 JSON 错误体；健康检查异常返回 503":
    "Aligned help and landing copy with vector + full-text hybrid retrieval, upload size limits and password recovery; unauthenticated visits redirect preserving return path; API 401/403 return JSON errors; health check returns 503 on failure.",
};
