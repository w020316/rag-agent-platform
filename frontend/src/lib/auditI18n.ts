const EXACT_DETAIL_EN: Record<string, string> = {
  登录成功: "Signed in",
  退出登录: "Signed out",
  注册账号: "Registered account",
  修改密码成功: "Password changed",
  通过找回流程重置密码成功: "Password reset via recovery flow",
  提交找回密码申请: "Submitted password recovery request",
  禁用账号尝试登录被拒绝: "Disabled account sign-in attempt rejected",
  注销个人账号: "Deleted account",
  新增评估记录: "Created evaluation",
  更新评估记录: "Updated evaluation",
  删除评估记录: "Deleted evaluation",
  新增检索评估记录: "Created retrieval evaluation record",
  修改检索评估记录: "Updated retrieval evaluation record",
  删除检索评估记录: "Deleted retrieval evaluation record",
  删除批量评测批次: "Deleted evaluation batch",
  删除链路记录: "Deleted trace record",
  撤销邀请码: "Revoked invite code",
  重置邮件通道熔断状态: "Reset email circuit breaker",
  发送测试邮件: "Sent test email",
  账号因连续登录失败被锁定: "Account locked due to consecutive failed sign-ins",
};

const KEEP_ZH_LABEL: Record<string, string> = {
  删除账号: "delete accounts",
  禁用账号: "disable accounts",
  启用账号: "enable accounts",
  OWNER: "owner",
  ADMIN: "admin",
  MEMBER: "member",
  VIEWER: "viewer",
  成员: "member",
  管理员: "admin",
  所有者: "owner",
};

function roleEn(role: string): string {
  return KEEP_ZH_LABEL[role] ?? role;
}

function batchOpEn(label: string): string {
  const map: Record<string, string> = {
    删除账号: "deleting accounts",
    禁用账号: "disabling accounts",
    启用账号: "enabling accounts",
    删除: "deleting",
    禁用: "disabling",
    启用: "enabling",
  };
  return map[label] ?? label;
}

function docUploadVerbEn(verb: string): string {
  switch (verb) {
    case "上传文档": return "Uploaded document";
    case "覆盖上传文档": return "Overwrote document by re-uploading";
    case "分片上传文档": return "Uploaded multipart document";
    case "分片覆盖上传文档": return "Overwrote document via multipart upload";
    default: return "Uploaded document";
  }
}

/** 审计详情多为后端中文模板（「…」包裹对象名），在英文模式下按模板映射 */
export function translateAuditDetail(detail: string | null | undefined, lang: "zh" | "en"): string {
  if (!detail) return "";
  if (lang !== "en") return detail;
  if (EXACT_DETAIL_EN[detail]) return EXACT_DETAIL_EN[detail];
  const patterns: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    // 登录/账号
    [/^登录失败（用户名：「(.+)」，剩余尝试 (\d+) 次）$/, (m) => `Sign-in failed (username: "${m[1]}", ${m[2]} ${Number(m[2]) === 1 ? "attempt" : "attempts"} remaining)`],
    [/^注销个人账号（用户名：「(.+)」）$/, (m) => `Deleted personal account (username: "${m[1]}")`],
    // 知识库（带后缀的放前面）
    [/^删除知识库「(.+)」：解绑会话 (\d+) 个、清理评估 (\d+) 条$/, (m) => `Deleted knowledge base "${m[1]}": unbound ${m[2]} conversation(s), removed ${m[3]} evaluation(s)`],
    [/^创建知识库「(.+)」（(.+)）$/, (m) => `Created knowledge base "${m[1]}" (${m[2]})`],
    [/^更新知识库「(.+)」配置（(.+)）$/, (m) => `Updated knowledge base "${m[1]}" config (${m[2]})`],
    [/^更新知识库「(.+)」$/, (m) => `Updated knowledge base "${m[1]}"`],
    [/^删除知识库「(.+)」$/, (m) => `Deleted knowledge base "${m[1]}"`],
    [/^创建知识库「(.+)」$/, (m) => `Created knowledge base "${m[1]}"`],
    // 文档（带知识库后缀 / 动作前缀）
    [/^(上传文档|覆盖上传文档|分片上传文档|分片覆盖上传文档)「(.+)」（知识库：(.+)）$/, (m) => `${docUploadVerbEn(m[1])} "${m[2]}" (KB: ${m[3]})`],
    [/^删除文档「(.+)」（知识库：(.+)）$/, (m) => `Deleted document "${m[1]}" (KB: ${m[2]})`],
    [/^重命名文档「(.+)」为「(.+)」$/, (m) => `Renamed document "${m[1]}" to "${m[2]}"`],
    [/^在知识库「(.+)」批量删除 (\d+) 份文档$/, (m) => `Batch deleted ${m[2]} document(s) in knowledge base "${m[1]}"`],
    [/^批量删除 (\d+) 个文档$/, (m) => `Batch deleted ${m[1]} document(s)`],
    [/^删除文档「(.+)」$/, (m) => `Deleted document "${m[1]}"`],
    [/^上传文档「(.+)」$/, (m) => `Uploaded document "${m[1]}"`],
    // API Key
    [/^创建 API Key「(.+)」$/, (m) => `Created API key "${m[1]}"`],
    [/^签发 API Key「(.+)」$/, (m) => `Issued API key "${m[1]}"`],
    [/^吊销 API Key「(.+)」$/, (m) => `Revoked API key "${m[1]}"`],
    [/^删除 API Key「(.+)」$/, (m) => `Deleted API key "${m[1]}"`],
    // MCP 工具
    [/^(启用|停用) MCP 工具「(.+)」$/, (m) => `${m[1] === "启用" ? "Enabled" : "Disabled"} MCP tool "${m[2]}"`],
    [/^试运行 MCP 工具「(.+)」$/, (m) => `Test-ran MCP tool "${m[1]}"`],
    [/^更新 MCP 工具「(.+)」$/, (m) => `Updated MCP tool "${m[1]}"`],
    [/^注册 MCP 工具「(.+)」$/, (m) => `Registered MCP tool "${m[1]}"`],
    [/^删除 MCP 工具「(.+)」$/, (m) => `Deleted MCP tool "${m[1]}"`],
    // 用户治理 / 批量操作
    [/^批量删除用户「(.+)」（租户 (\d+)，(并清理租户数据|保留团队数据)）$/, (m) => `Batch deleted user "${m[1]}" (tenant ${m[2]}, ${m[3] === "并清理租户数据" ? "tenant data also cleaned" : "team data kept"})`],
    [/^删除用户「(.+)」（租户 (\d+)，(并清理租户数据|保留团队数据)）$/, (m) => `Deleted user "${m[1]}" (tenant ${m[2]}, ${m[3] === "并清理租户数据" ? "tenant data also cleaned" : "team data kept"})`],
    [/^批量(禁用|启用)用户「(.+)」$/, (m) => `Batch ${m[1] === "禁用" ? "disabled" : "enabled"} user "${m[2]}"`],
    [/^批量(.+)：成功 (\d+)，跳过 (\d+)(?:（成功对象：(.+)）)?$/, (m) => `Batch ${batchOpEn(m[1])}: ${m[2]} succeeded, ${m[3]} skipped${m[4] ? ` (succeeded: ${m[4]})` : ""}`],
    [/^用户「(.+)」被启用$/, (m) => `User "${m[1]}" enabled`],
    [/^用户「(.+)」被禁用$/, (m) => `User "${m[1]}" disabled`],
    [/^用户「(.+)」角色变更为 (.+)$/, (m) => `User "${m[1]}" role changed to ${roleEn(m[2])}`],
    [/^启用用户「(.+)」$/, (m) => `Enabled user "${m[1]}"`],
    [/^禁用用户「(.+)」$/, (m) => `Disabled user "${m[1]}"`],
    [/^删除用户「(.+)」$/, (m) => `Deleted user "${m[1]}"`],
    [/^按管理员指定密码重置用户「(.+)」的密码$/, (m) => `Reset password for "${m[1]}" with admin-specified password`],
    [/^重置用户「(.+)」的密码$/, (m) => `Reset password for "${m[1]}"`],
    [/^删除租户 (\d+)(?:（原用户：(.+)）)?，共清理 (\d+) 个账号及全部租户数据$/, (m) => `Deleted tenant ${m[1]}${m[2] ? ` (former owner: ${m[2]})` : ""}: cleaned up ${m[3]} account(s) and all tenant data`],
    // 团队邀请 / 成员
    [/^生成邀请码（角色 (.+)，有效期 (\d+) 小时）$/, (m) => `Generated invite code (role ${roleEn(m[1])}, valid for ${m[2]} hours)`],
    [/^成员「(.+)」租户角色变更为 (.+)$/, (m) => `Member "${m[1]}" tenant role changed to ${roleEn(m[2])}`],
    [/^重置成员「(.+)」的登录密码$/, (m) => `Reset sign-in password for member "${m[1]}"`],
    [/^将租户所有权转让给成员「(.+)」(?:（原所有者：(.+)）)?$/, (m) => `Transferred tenant ownership to member "${m[1]}"${m[2] ? ` (previous owner: ${m[2]})` : ""}`],
    [/^用户「(.+)」退出团队（租户 (\d+)），恢复为个人租户 (\d+)$/, (m) => `User "${m[1]}" left team (tenant ${m[2]}) and switched back to personal tenant ${m[3]}`],
    [/^将成员「(.+)」移出团队$/, (m) => `Removed member "${m[1]}" from team`],
    // 会话 / 链路 / 系统配置 / 数据治理
    [/^管理员删除会话「(.+)」（归属用户ID：(\d+)）$/, (m) => `Admin deleted conversation "${m[1]}" (owner user ID: ${m[2]})`],
    [/^Trace 保留天数调整为 (.+)$/, (m) => `Trace retention changed to ${m[1]} days`],
    [/^相关性阈值调整为 (.+)$/, (m) => `Relevance threshold changed to ${m[1]}`],
    [/^每分钟请求上限调整为 (.+)$/, (m) => `Rate limit (RPM) changed to ${m[1]}`],
    [/^清理孤儿数据（(.+)）$/, (m) => `Cleaned up orphan data (${m[1]})`],
  ];
  for (const [re, fn] of patterns) {
    const m = detail.match(re);
    if (m) return fn(m);
  }
  return detail;
}
