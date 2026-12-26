/** 产品支持邮箱：默认使用已公示支持邮箱，可通过 NEXT_PUBLIC_SUPPORT_EMAIL 覆盖（仅用于公开 mailto 支持入口） */
export const DEFAULT_SUPPORT_EMAIL = "1181264839@qq.com";
export const SUPPORT_EMAIL = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL || DEFAULT_SUPPORT_EMAIL).trim() || DEFAULT_SUPPORT_EMAIL;
export const FEEDBACK_ISSUES_URL = "https://github.com/w020316/rag-agent-platform/issues";
/** 运营主体与备案号仅来自部署环境变量，未配置时如实展示「暂未公示」，绝不编造 */
export const OPERATOR_NAME = (process.env.NEXT_PUBLIC_OPERATOR_NAME || "").trim();
export const ICP_NUMBER = (process.env.NEXT_PUBLIC_ICP_NUMBER || "").trim();

/** 未配置支持邮箱时的统一友好说明（与实际环境变量状态保持一致，不声称“已改为产品支持邮箱”） */
export const SUPPORT_EMAIL_FALLBACK = {
  zh: "暂未单独配置支持邮箱；可通过下方 GitHub Issues 或联系团队管理员获取支持。",
  en: "A dedicated support email is not configured yet; reach us via GitHub Issues below or contact your team administrator for support.",
} as const;
