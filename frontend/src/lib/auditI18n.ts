const EXACT_DETAIL_EN: Record<string, string> = {
  登录成功: "Signed in",
  退出登录: "Signed out",
  注册账号: "Registered account",
  修改密码成功: "Password changed",
  通过找回流程重置密码成功: "Password reset via recovery flow",
  注销个人账号: "Deleted account",
  新增评估记录: "Created evaluation",
  更新评估记录: "Updated evaluation",
  删除评估记录: "Deleted evaluation",
  删除链路记录: "Deleted trace record",
  重置邮件通道熔断状态: "Reset email circuit breaker",
  发送测试邮件: "Sent test email",
  账号因连续登录失败被锁定: "Account locked due to consecutive failed sign-ins",
};

/** 审计详情多为后端中文模板（「…」包裹对象名），在英文模式下按模板映射 */
export function translateAuditDetail(detail: string | null | undefined, lang: "zh" | "en"): string {
  if (!detail) return "";
  if (lang !== "en") return detail;
  if (EXACT_DETAIL_EN[detail]) return EXACT_DETAIL_EN[detail];
  const patterns: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    [/^删除知识库「(.+)」$/, (m) => `Deleted knowledge base "${m[1]}"`],
    [/^创建知识库「(.+)」$/, (m) => `Created knowledge base "${m[1]}"`],
    [/^更新知识库「(.+)」$/, (m) => `Updated knowledge base "${m[1]}"`],
    [/^用户「(.+)」被启用$/, (m) => `User "${m[1]}" enabled`],
    [/^用户「(.+)」被禁用$/, (m) => `User "${m[1]}" disabled`],
    [/^启用用户「(.+)」$/, (m) => `Enabled user "${m[1]}"`],
    [/^禁用用户「(.+)」$/, (m) => `Disabled user "${m[1]}"`],
    [/^删除用户「(.+)」$/, (m) => `Deleted user "${m[1]}"`],
    [/^按管理员指定密码重置用户「(.+)」的密码$/, (m) => `Reset password for "${m[1]}" with admin-specified password`],
    [/^重置用户「(.+)」的密码$/, (m) => `Reset password for "${m[1]}"`],
    [/^签发 API Key「(.+)」$/, (m) => `Issued API key "${m[1]}"`],
    [/^吊销 API Key「(.+)」$/, (m) => `Revoked API key "${m[1]}"`],
    [/^删除 API Key「(.+)」$/, (m) => `Deleted API key "${m[1]}"`],
    [/^注册 MCP 工具「(.+)」$/, (m) => `Registered MCP tool "${m[1]}"`],
    [/^删除 MCP 工具「(.+)」$/, (m) => `Deleted MCP tool "${m[1]}"`],
    [/^删除文档「(.+)」$/, (m) => `Deleted document "${m[1]}"`],
    [/^上传文档「(.+)」$/, (m) => `Uploaded document "${m[1]}"`],
    [/^批量删除 (\d+) 个文档$/, (m) => `Batch deleted ${m[1]} documents`],
  ];
  for (const [re, fn] of patterns) {
    const m = detail.match(re);
    if (m) return fn(m);
  }
  return detail;
}
