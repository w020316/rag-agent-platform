/**
 * v2.6.0 体验测试修复新增文案的英文翻译（认证/公开页、只读成员、团队、工具、知识库、设置、管理台、会话等）。
 */
export const v26Dict: Record<string, string> = {
  /* ===== 文档元信息 ===== */
  "NexusRAG — 企业级智能知识库与 Agent 问答平台": "NexusRAG — Enterprise Knowledge Base & Agent Q&A Platform",
  "404 — 页面未找到 | NexusRAG": "404 — Page Not Found | NexusRAG",
  "404 — 页面未找到": "404 — Page Not Found",
  "您访问的页面不存在或已被移除，可返回首页或登录后继续使用。":
    "The page you requested does not exist or has been removed. Return home or sign in to continue.",
  "返回首页": "Back to Home",
  "登录 / 注册": "Sign in / Register",
  "帮助文档": "Help & Docs",

  /* ===== 工作台/会话全局 ===== */
  "正在恢复登录状态...": "Restoring your session...",
  "正在跳转登录页...": "Redirecting to sign-in...",
  "只读成员模式：可查看知识库、历史会话与检索结果，无法发送消息或创建、修改、删除内容。":
    "Viewer mode: you can view knowledge bases, chat history and search results, but cannot send messages or create, edit or delete content.",
  "请求响应较慢，仍在等待服务器返回，请稍候…":
    "The request is taking longer than usual; still waiting for the server, please hold on…",

  /* ===== 登录/注册/找回 ===== */
  "登录已过期，请重新登录后继续操作。": "Your session has expired. Please sign in again to continue.",
  "登录成功后将返回原页面：": "You will return to the original page after signing in: ",
  "已识别团队邀请码": "Team invite code detected",
  "已识别团队邀请码，注册后将自动加入对应团队。":
    "Team invite code detected — you will join the team automatically after signing up.",
  "注册 NexusRAG 账号": "Create your NexusRAG account",
  "创建账号后即可使用知识库问答与 Agent 能力":
    "Create an account to use knowledge-base Q&A and Agent capabilities",
  "注册失败，请稍后重试": "Registration failed, please try again later",
  "2 个字符以上": "At least 2 characters",
  "密码": "Password",
  "确认密码": "Confirm password",
  "再次输入密码": "Re-enter password",
  "团队邀请码（可选）": "Team invite code (optional)",
  "有邀请链接时会自动填入": "Filled automatically from an invite link",
  "至少 6 位，包含字母和数字": "At least 6 characters, with letters and digits",
  "密码至少需要 6 位，且同时包含字母和数字":
    "Password must be at least 6 characters and include both letters and digits",
  "密码要求：至少 6 位，且同时包含字母和数字":
    "Password requirement: at least 6 characters, with both letters and digits",
  "密码要求：至少 6 位，且同时包含字母和数字。":
    "Password requirement: at least 6 characters, with both letters and digits.",
  "请输入密码": "Please enter your password",
  "大写锁定已开启，请输入时注意大小写": "Caps Lock is on — watch letter case while typing",
  "登录中...": "Signing in...",
  "注册中...": "Registering...",
  "提交中...": "Submitting...",
  "已有账号？": "Already have an account?",
  "创建账号": "Create account",
  "首次请求超时（可能是首次冷启动），正在自动重试并继续等待，请勿关闭页面...":
    "First request timed out (possibly a cold start); retrying automatically and still waiting — please keep this page open...",

  /* ===== 重置密码页 ===== */
  "重置链接缺少 token，请重新发起找回": "The reset link is missing a token — please request a new reset",
  "重置失败，请重新发起找回": "Reset failed — please request a new reset",
  "设置新密码": "Set a new password",
  "密码已重置成功，所有旧登录会话已失效。": "Password reset succeeded; all previous sessions are now invalid.",

  /* ===== 分享页 ===== */
  "分享链接缺少 token，请向分享者获取完整链接":
    "The share link is missing a token — ask the sharer for the complete link",
  "共享会话": "Shared conversation",
  "分享链接无效或已取消": "The share link is invalid or has been revoked",
  "访问密码不正确，请重试": "Incorrect access password, please try again",
  "请输入访问密码": "Please enter the access password",
  "NexusRAG 只读分享": "NexusRAG read-only share",
  "正在加载共享会话...": "Loading shared conversation...",
  "无法查看该分享": "Unable to view this share",
  "该分享已设置访问密码": "This share is password protected",
  "请输入分享者提供的访问密码后查看内容。":
    "Enter the access password from the sharer to view the content.",
  "访问密码": "Access password",
  "查看": "View",
  "隐私提示：本页内容由分享者主动公开，可能包含企业内部信息，请勿转发到公开渠道。":
    "Privacy notice: the sharer published this content publicly; it may contain internal information — do not forward it to public channels.",
  "如发现敏感信息被误分享，请联系分享者取消分享，或通过":
    "If sensitive information was shared by mistake, ask the sharer to revoke the share, or contact us via",
  "联系平台处理。": "to have the platform handle it.",
  "用户": "User",
  "Nexus 助手": "Nexus Assistant",
  "参数：": "Arguments: ",
  "结果：": "Result: ",
  "该会话暂无可展示的消息": "This conversation has no messages to display",
  "· 链接永久有效": "· Link never expires",

  /* ===== 设置页 ===== */
  "仅展示最近 30 天内创建的登录会话；已退出或过期的设备不会出现在列表中。":
    "Only sign-in sessions created in the last 30 days are shown; signed-out or expired devices do not appear in the list.",

  /* ===== 团队成员 ===== */
  "邮箱格式不正确，请填写如 name@company.com；也可留空仅生成邀请链接":
    "Invalid email format — use something like name@company.com, or leave blank to only generate an invite link",
  "邮件服务可用，填写邮箱后将尝试直发邀请邮件":
    "Mail service is available; entering an email will attempt to send the invite email directly",
  "邮件服务当前暂不可用，邀请将生成邀请链接，请复制链接发送给成员":
    "Mail service is currently unavailable; an invite link will be generated — copy it to your teammate",
  "当前未配置邮件服务，邀请将生成邀请链接，请复制链接发送给成员":
    "Mail service is not configured; an invite link will be generated — copy it to your teammate",
  "刷新邀请码列表": "Refresh invite list",
  "新密码（至少 6 位，需包含字母与数字）": "New password (at least 6 characters with letters and digits)",
  "输入新密码（至少 6 位，含字母和数字）": "Enter a new password (at least 6 characters with letters and digits)",

  /* ===== MCP 工具 ===== */
  "只读成员模式无法注册工具": "Viewer mode cannot register tools",
  "只读成员模式无法启停工具": "Viewer mode cannot enable or disable tools",
  "只读成员模式无法试运行工具": "Viewer mode cannot test-run tools",
  "只读成员模式无法编辑工具": "Viewer mode cannot edit tools",
  "只读成员模式无法注销工具": "Viewer mode cannot deregister tools",
  "暂无已注册的 MCP 工具（只读成员模式无法注册工具）。工具按租户隔离，仅本租户可见。":
    "No MCP tools registered (viewer mode cannot register tools). Tools are isolated per tenant and visible only within this tenant.",

  /* ===== 知识库 ===== */
  "请选择目标知识库后再移动": "Please select a target knowledge base before moving",
  "只读成员模式无法上传文档": "Viewer mode cannot upload documents",
  "只读成员模式：无法上传文档": "Viewer mode: cannot upload documents",
  "只读成员模式无法创建知识库": "Viewer mode cannot create knowledge bases",
  "只读成员模式无法重命名知识库": "Viewer mode cannot rename knowledge bases",
  "只读成员模式无法调整分块参数": "Viewer mode cannot adjust chunk settings",
  "只读成员模式无法删除知识库": "Viewer mode cannot delete knowledge bases",
  "等待解析": "Waiting to parse",

  /* ===== 问答 ===== */
  "只读成员模式：可查看历史会话、引用与导出内容，无法发送消息、重新生成或提交反馈。":
    "Viewer mode: you can view chat history, citations and exports, but cannot send messages, regenerate answers or submit feedback.",
  "只读成员模式无法发送消息": "Viewer mode cannot send messages",
  "只读成员模式，无法输入消息": "Viewer mode — cannot type messages",
  "只读成员模式无法创建分享链接": "Viewer mode cannot create share links",
  "只读成员模式无法提交反馈": "Viewer mode cannot submit feedback",
  "只读成员模式无法重新生成": "Viewer mode cannot regenerate answers",
  "已停止本次重新生成，已保留原回答": "Regeneration stopped; the previous answer was kept",
  "回答失败：": "Answer failed: ",
  "已打开打印视图，请在打印窗口选择「另存为 PDF」保存文件":
    "Print view opened — choose \"Save as PDF\" in the print dialog to save the file",
  "当前租户暂无已启用的外部 MCP 工具，可在「工具管理」页注册。":
    "This tenant has no enabled external MCP tools; register them on the Tools page.",
  "正在检查该会话的分享状态...": "Checking this conversation's share status...",
  "正在唤醒后端服务（首次冷启动约需 30–60 秒）...":
    "Waking up the backend (first cold start takes about 30–60s)...",

  /* ===== 侧栏 ===== */
  "正在搜索对话...": "Searching conversations...",
  "正在搜索消息内容...": "Searching message contents...",
  "标题未匹配，以下为消息内容命中": "No title matches — showing message content hits below",
  "加载历史对话中": "Loading conversations",
  "搜索对话中": "Searching conversations",
  "对话 #": "Conversation #",
  "整理会话": "Organize conversation",
  "主题与语言": "Theme & language",
  "界面语言": "Interface language",

  /* ===== 管理控制台 ===== */
  "暂无可导出的用户": "No users to export",
  "导出用户失败": "Failed to export users",
  "导出中...": "Exporting...",
  "自定义密码至少需要 6 个字符": "Custom password must be at least 6 characters",
  "自定义密码需同时包含字母和数字": "Custom password must include both letters and digits",
  "健康状态自动刷新间隔": "Health auto-refresh interval",
  "自动刷新：关闭": "Auto refresh: Off",
  "每 30 秒自动刷新": "Auto refresh every 30s",
  "每 60 秒自动刷新": "Auto refresh every 60s",
  "刷新健康": "Refresh health",
  "更新于": "Updated",
  "左右滑动查看完整列": "Swipe horizontally to see all columns",
  "重置用户密码": "Reset user password",
  "关闭重置密码窗口": "Close reset password dialog",
  "自定义密码（可选；留空则自动生成一次性临时密码）":
    "Custom password (optional; leave blank to generate a one-time temporary password)",
  "至少 6 位，需同时包含字母和数字": "At least 6 characters, with both letters and digits",
  "留空时将生成临时密码并在下一步展示；自定义密码需至少 6 位且同时包含字母和数字。":
    "Leave blank to generate a temporary password shown in the next step; a custom password needs at least 6 characters with both letters and digits.",
  "确认重置": "Confirm reset",
  "密码重置结果": "Password reset result",
  "重置密码（可自定义或自动生成临时密码）":
    "Reset password (custom or auto-generated temporary password)",
  "按当前筛选条件导出全部用户（CSV，时间为本地时区）":
    "Export all users matching current filters (CSV, local time)",
  "加载用户列表": "Loading users",
  "加载审计日志": "Loading audit logs",
  "加载中...": "Loading...",

  /* ===== 通用与会话补充 ===== */
  "完成": "Done",
  "新对话": "New chat",
  "通用问答": "General Q&A",
  "暂无": "None",
  "永久": "Never",
  "到期": "Expires",
  "已赞": "Liked",
  "已踩": "Disliked",
  "输入问题": "Ask a question",
  "输入问题，Enter 发送": "Ask a question — Enter to send",
  "Enter 发送 · Shift+Enter 换行": "Enter to send · Shift+Enter for newline",
  "返回摘要：": "Response summary: ",
  "入参：": "Arguments: ",
  "停止生成：中断本次请求（尚未输出内容时将不会保存回答，可点击重新生成）":
    "Stop generating: aborts this request (if nothing was output yet, the answer is not saved; you can regenerate)",
  "获取当前时间": "Get current time",
  "按北京时间返回当前日期时间": "Return current date/time in Beijing time",
  "查询知识库统计": "Query knowledge base stats",
  "查询知识库名称与已就绪文档数量": "Get KB names and ready document counts",
  "列出外部 MCP 工具": "List external MCP tools",
  "列出当前租户已启用的 MCP 工具及参数说明": "List enabled MCP tools and parameter docs for this tenant",
  "调用外部 MCP 工具": "Call external MCP tool",
  "调用已启用的外部 MCP 工具（禁用后所有外部工具均不可用）":
    "Call an enabled external MCP tool (disabling this blocks all external tools)",
  "会话可用工具": "Available tools for this conversation",
  "Agent 会按问题自动决定是否调用；此处禁用的工具仅对当前会话生效，刷新页面后恢复。":
    "The Agent decides per question whether to call a tool; tools disabled here apply only to this conversation and reset on refresh.",
  "关闭工具面板": "Close tool panel",
  "内置工具": "Built-in tools",
  "管理工具": "Manage tools",
  "已禁用「调用外部 MCP 工具」，以下外部工具即使勾选也不会被调用。":
    "\"Call external MCP tool\" is disabled — external tools below will not be called even if checked.",
  "暂无描述": "No description",
  "点击查看可用工具，并可按会话临时启用/禁用": "View available tools and toggle them for this conversation",
  "我的分享": "My shares",
  "（加载中…）": " (loading...)",
  "分享状态加载失败：": "Failed to load share status: ",
  "分享列表加载失败：": "Failed to load shares: ",
  "正在确认当前分享状态，避免重复生成链接": "Checking this conversation's share status to avoid duplicate links",
  "确认取消分享": "Confirm revoke",
  "注册 MCP 工具": "Register MCP tool",
};
