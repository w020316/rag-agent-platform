/** 审计动作枚举 → 中/英可读标签（覆盖后端全部 audit action、settings/admin 旧键及常见扩展前缀） */

const ZH_LABELS: Record<string, string> = {
  // 登录 / 账号 / 密码
  LOGIN_SUCCESS: "登录成功",
  LOGIN_FAILED: "登录失败",
  LOGIN_FAIL: "登录失败",
  LOGIN_LOCKED: "账号锁定",
  LOGIN_DISABLED: "禁用账号登录被拒",
  LOGOUT: "退出登录",
  REGISTER: "注册账号",
  ACCOUNT_REGISTER: "注册账号",
  FORGOT_PASSWORD: "找回密码申请",
  PASSWORD_CHANGE: "修改密码",
  PASSWORD_RESET: "重置密码",
  ACCOUNT_DELETE: "注销个人账号",

  // 用户治理（含 settings/admin 旧映射）
  USER_RESET_PASSWORD: "重置用户密码",
  USER_DISABLE: "禁用账号",
  USER_ENABLE: "启用账号",
  USER_DELETE: "删除用户",
  USER_ROLE_CHANGE: "用户角色变更",
  USER_BATCH: "批量用户治理",
  USER_CREATE: "新建用户",
  USER_UPDATE: "更新用户信息",
  MEMBER_ADD: "添加成员",
  MEMBER_INVITE: "邀请成员",
  MEMBER_REMOVE: "移除成员",
  MEMBER_ROLE_CHANGE: "成员角色变更",

  // API Key（含 API_KEY_* 与旧 APIKEY_*）
  API_KEY_CREATE: "创建 API Key",
  API_KEY_REVOKE: "吊销 API Key",
  API_KEY_DELETE: "删除 API Key",
  APIKEY_CREATE: "创建 API Key",
  APIKEY_REVOKE: "吊销 API Key",
  APIKEY_DELETE: "删除 API Key",

  // MCP 工具（含 MCP_TOOL_* 与旧 MCP_*）
  MCP_TOOL_CREATE: "注册 MCP 工具",
  MCP_TOOL_REGISTER: "注册 MCP 工具",
  MCP_TOOL_UPDATE: "更新 MCP 工具",
  MCP_TOOL_DELETE: "删除 MCP 工具",
  MCP_TOOL_TOGGLE: "启用/停用 MCP 工具",
  MCP_TOOL_TEST: "试运行 MCP 工具",
  MCP_CREATE: "注册 MCP 工具",
  MCP_UPDATE: "更新 MCP 工具",
  MCP_DELETE: "删除 MCP 工具",

  // 知识库 / 文档
  KB_CREATE: "创建知识库",
  KB_UPDATE: "更新知识库",
  KB_DELETE: "删除知识库",
  KB_RENAME: "重命名知识库",
  KB_REINDEX: "重建知识库索引",
  KB_EXPORT: "导出知识库",
  DOC_UPLOAD: "上传文档",
  DOC_OVERWRITE: "覆盖文档",
  DOC_UPDATE: "更新文档",
  DOC_RENAME: "重命名文档",
  DOC_DELETE: "删除文档",
  DOC_BATCH_DELETE: "批量删除文档",
  DOC_BATCH_MOVE: "批量移动文档",
  DOC_REINDEX: "重建文档索引",
  DOC_RETRY: "重试文档处理",
  DOC_CANCEL: "取消文档处理",
  DOC_PREVIEW: "预览文档",

  // 租户 / 邀请 / 成员
  TENANT_CREATE: "创建租户",
  TENANT_UPDATE: "更新租户",
  TENANT_DELETE: "删除租户",
  TENANT_INVITE_CREATE: "生成邀请码",
  TENANT_INVITE_REVOKE: "撤销邀请码",
  TENANT_INVITE_ACCEPT: "接受邀请加入团队",
  TENANT_MEMBER_ROLE: "成员角色变更",
  TENANT_MEMBER_REMOVE: "移除成员",
  TENANT_MEMBER_RESET_PASSWORD: "重置成员密码",
  TENANT_OWNERSHIP_TRANSFER: "转让团队所有权",
  TENANT_LEAVE: "退出团队",
  INVITE_CREATE: "创建邀请",
  INVITE_REVOKE: "撤销邀请",
  INVITE_ACCEPT: "接受邀请",
  INVITE_EXPIRE: "邀请过期",

  // 会话 / 分享
  CONVERSATION_CREATE: "新建会话",
  CONVERSATION_DELETE: "删除会话",
  CONVERSATION_ADMIN_DELETE: "管理员删除会话",
  CONVERSATION_EXPORT: "导出会话",
  CONVERSATION_SHARE: "分享会话",
  CONVERSATION_UNSHARE: "取消分享",
  SHARE_CREATE: "创建分享链接",
  SHARE_UPDATE: "更新分享设置",
  SHARE_REVOKE: "取消分享链接",
  SHARE_DELETE: "删除分享链接",
  SHARE_ACCESS: "访问分享链接",

  // 评测 / 链路 / 配置 / 系统 / 邮件
  EVAL_CREATE: "新增评估记录",
  EVAL_UPDATE: "更新评估记录",
  EVAL_DELETE: "删除评估记录",
  EVAL_BATCH_RUN: "批量回归评测",
  EVAL_BATCH_DELETE: "删除评测批次",
  EVAL_EXPORT: "导出评估记录",
  TRACE_DELETE: "删除链路记录",
  TRACE_EXPORT: "导出链路记录",
  CONFIG_UPDATE: "更新系统配置",
  CONFIG_RESET: "重置系统配置",
  SYSTEM_CONFIG: "系统配置变更",
  DATA_ORPHAN_CLEANUP: "清理孤儿数据",
  MAIL_CIRCUIT_RESET: "重置邮件熔断",
  MAIL_TEST: "发送测试邮件",
};

const EN_LABELS: Record<string, string> = {
  // Auth / account / password
  LOGIN_SUCCESS: "Signed in",
  LOGIN_FAILED: "Sign-in failed",
  LOGIN_FAIL: "Sign-in failed",
  LOGIN_LOCKED: "Account locked",
  LOGIN_DISABLED: "Disabled account sign-in blocked",
  LOGOUT: "Signed out",
  REGISTER: "Account registered",
  ACCOUNT_REGISTER: "Account registered",
  FORGOT_PASSWORD: "Password recovery requested",
  PASSWORD_CHANGE: "Password changed",
  PASSWORD_RESET: "Password reset",
  ACCOUNT_DELETE: "Account deleted",

  // User governance
  USER_RESET_PASSWORD: "Reset user password",
  USER_DISABLE: "Disable account",
  USER_ENABLE: "Enable account",
  USER_DELETE: "Delete user",
  USER_ROLE_CHANGE: "User role change",
  USER_BATCH: "Batch user action",
  USER_CREATE: "Create user",
  USER_UPDATE: "Update user",
  MEMBER_ADD: "Add member",
  MEMBER_INVITE: "Invite member",
  MEMBER_REMOVE: "Remove member",
  MEMBER_ROLE_CHANGE: "Member role change",

  // API Key
  API_KEY_CREATE: "Create API key",
  API_KEY_REVOKE: "Revoke API key",
  API_KEY_DELETE: "Delete API key",
  APIKEY_CREATE: "Create API key",
  APIKEY_REVOKE: "Revoke API key",
  APIKEY_DELETE: "Delete API key",

  // MCP tools
  MCP_TOOL_CREATE: "Register MCP tool",
  MCP_TOOL_REGISTER: "Register MCP tool",
  MCP_TOOL_UPDATE: "Update MCP tool",
  MCP_TOOL_DELETE: "Delete MCP tool",
  MCP_TOOL_TOGGLE: "Enable/disable MCP tool",
  MCP_TOOL_TEST: "Test-run MCP tool",
  MCP_CREATE: "Register MCP tool",
  MCP_UPDATE: "Update MCP tool",
  MCP_DELETE: "Delete MCP tool",

  // KB / documents
  KB_CREATE: "Create knowledge base",
  KB_UPDATE: "Update knowledge base",
  KB_DELETE: "Delete knowledge base",
  KB_RENAME: "Rename knowledge base",
  KB_REINDEX: "Reindex knowledge base",
  KB_EXPORT: "Export knowledge base",
  DOC_UPLOAD: "Upload document",
  DOC_OVERWRITE: "Overwrite document",
  DOC_UPDATE: "Update document",
  DOC_RENAME: "Rename document",
  DOC_DELETE: "Delete document",
  DOC_BATCH_DELETE: "Batch delete documents",
  DOC_BATCH_MOVE: "Batch move documents",
  DOC_REINDEX: "Reindex document",
  DOC_RETRY: "Retry document processing",
  DOC_CANCEL: "Cancel document processing",
  DOC_PREVIEW: "Preview document",

  // Tenant / invites / members
  TENANT_CREATE: "Create tenant",
  TENANT_UPDATE: "Update tenant",
  TENANT_DELETE: "Delete tenant",
  TENANT_INVITE_CREATE: "Create invite code",
  TENANT_INVITE_REVOKE: "Revoke invite code",
  TENANT_INVITE_ACCEPT: "Accept team invite",
  TENANT_MEMBER_ROLE: "Member role change",
  TENANT_MEMBER_REMOVE: "Remove member",
  TENANT_MEMBER_RESET_PASSWORD: "Reset member password",
  TENANT_OWNERSHIP_TRANSFER: "Transfer ownership",
  TENANT_LEAVE: "Leave team",
  INVITE_CREATE: "Create invite",
  INVITE_REVOKE: "Revoke invite",
  INVITE_ACCEPT: "Accept invite",
  INVITE_EXPIRE: "Invite expired",

  // Conversations / shares
  CONVERSATION_CREATE: "Create conversation",
  CONVERSATION_DELETE: "Delete conversation",
  CONVERSATION_ADMIN_DELETE: "Admin delete conversation",
  CONVERSATION_EXPORT: "Export conversation",
  CONVERSATION_SHARE: "Share conversation",
  CONVERSATION_UNSHARE: "Unshare conversation",
  SHARE_CREATE: "Create share link",
  SHARE_UPDATE: "Update share settings",
  SHARE_REVOKE: "Revoke share link",
  SHARE_DELETE: "Delete share link",
  SHARE_ACCESS: "Access share link",

  // Evaluation / traces / config / system
  EVAL_CREATE: "Create evaluation",
  EVAL_UPDATE: "Update evaluation",
  EVAL_DELETE: "Delete evaluation",
  EVAL_BATCH_RUN: "Run batch regression",
  EVAL_BATCH_DELETE: "Delete evaluation batch",
  EVAL_EXPORT: "Export evaluations",
  TRACE_DELETE: "Delete trace",
  TRACE_EXPORT: "Export traces",
  CONFIG_UPDATE: "Update config",
  CONFIG_RESET: "Reset config",
  SYSTEM_CONFIG: "System config change",
  DATA_ORPHAN_CLEANUP: "Clean up orphan data",
  MAIL_CIRCUIT_RESET: "Reset mail circuit breaker",
  MAIL_TEST: "Send test email",
};

const ZH_TOKENS: Record<string, string> = {
  API: "API", KEY: "密钥", MCP: "MCP", TOOL: "工具", KB: "知识库", DOC: "文档", DOCUMENT: "文档",
  USER: "用户", MEMBER: "成员", TENANT: "团队", ROLE: "角色", PASSWORD: "密码", ACCOUNT: "账号",
  AUTH: "认证", LOGIN: "登录", LOGOUT: "退出", INVITE: "邀请", SHARE: "分享", LINK: "链接",
  EVAL: "评估", TRACE: "链路", CONFIG: "配置", SYSTEM: "系统", MAIL: "邮件", EMAIL: "邮件",
  ADMIN: "管理员", SESSION: "会话", BATCH: "批量", DATA: "数据", FILE: "文件", MODEL: "模型",
  CREATE: "创建", ADD: "新增", REGISTER: "注册", UPDATE: "更新", EDIT: "编辑", MODIFY: "修改",
  DELETE: "删除", REMOVE: "移除", REVOKE: "吊销", CANCEL: "取消", RESET: "重置", TEST: "测试",
  ENABLE: "启用", DISABLE: "禁用", TOGGLE: "启停", UPLOAD: "上传", DOWNLOAD: "下载", EXPORT: "导出",
  IMPORT: "导入", RETRY: "重试", FAILED: "失败", SUCCESS: "成功", FAIL: "失败", VIEW: "查看",
};

const EN_ACRONYMS = new Set(["API", "MCP", "KB", "ID", "URL", "HTTP", "SMTP", "PDF", "CSV", "AI", "RAG", "UI"]);

/** 英文未知动作：FOO_BAR_BAZ → Foo bar baz（常见缩写保留大写） */
function humanizeEn(action: string): string {
  const tokens = action.trim().split(/[_\s-]+/).filter(Boolean);
  if (!tokens.length) return "Unknown action";
  const words = tokens.map((t, i) => {
    const up = t.toUpperCase();
    if (EN_ACRONYMS.has(up)) return up;
    const low = t.toLowerCase();
    return i === 0 ? low.charAt(0).toUpperCase() + low.slice(1) : low;
  });
  return words.join(" ");
}

/** 中文未知动作：优先用已知词元拼出可读短句，绝不裸抛 SNAKE_CASE */
function humanizeZh(action: string): string {
  const tokens = action.trim().split(/[_\s-]+/).filter(Boolean);
  if (!tokens.length) return "未知操作";
  const parts = tokens.map((t) => ZH_TOKENS[t.toUpperCase()] ?? (ZH_TOKENS[t] || t));
  const zhCount = parts.filter((p) => /[\u4e00-\u9fff]/.test(p)).length;
  if (zhCount === 0) return humanizeEn(action) + " 操作";
  // 中文词元紧凑拼接（英文缩写如 API/Key 前后适度留白）
  let out = "";
  parts.forEach((p, idx) => {
    const isAscii = /^[A-Za-z0-9]+$/.test(p);
    const prev = idx > 0 ? parts[idx - 1] : "";
    const prevAscii = /^[A-Za-z0-9]+$/.test(prev);
    if (out && ((isAscii && prevAscii) || (isAscii && !prevAscii) || (!isAscii && prevAscii))) out += " ";
    out += p;
  });
  return out;
}

/**
 * 审计动作枚举 → 中/英可读标签。调用方建议给动作单元格加 title={action} 以便核对原始代码。
 */
export function getAuditActionLabel(action: string | null | undefined, lang: "zh" | "en"): string {
  if (!action || !action.trim()) return lang === "zh" ? "未知操作" : "Unknown action";
  const key = action.trim();
  const table = lang === "zh" ? ZH_LABELS : EN_LABELS;
  if (table[key]) return table[key];
  const upper = key.toUpperCase();
  if (table[upper]) return table[upper];
  if (/^[A-Z0-9_\-\s]+$/i.test(key) && /[_\-]/.test(key)) {
    return lang === "zh" ? humanizeZh(upper) : humanizeEn(upper);
  }
  if (/^[\u4e00-\u9fff]/.test(key)) return key;
  return lang === "zh" ? humanizeZh(key) : humanizeEn(key);
}
