export const SUPPORT_EMAIL = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "").trim();
export const FEEDBACK_ISSUES_URL = "https://github.com/w020316/rag-agent-platform/issues";
/** 运营主体与备案号仅来自部署环境变量，未配置时如实展示「暂未公示」，绝不编造 */
export const OPERATOR_NAME = (process.env.NEXT_PUBLIC_OPERATOR_NAME || "").trim();
export const ICP_NUMBER = (process.env.NEXT_PUBLIC_ICP_NUMBER || "").trim();
