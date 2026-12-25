"use client";

import { useEffect, useLayoutEffect } from "react";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";
import { ZH_EN } from "../lib/i18n-text";

/**
 * 全站业务文案英文渲染（缺失功能 #3）：语言切换为英文时，对已渲染 DOM 的
 * 文本节点与 placeholder/title/aria-label 属性做匹配替换。
 * - 语言状态直接订阅全局 store，切换后在同一帧同步翻译/还原，当前页面立即生效
 * - 字典未收录的文案保持中文（渐进补齐，无裸 key、无缺译白屏）
 * - 跳过 code/pre/textarea/脚本类内容与 data-no-i18n 子树（聊天消息、
 *   用户内容、代码示例等不做翻译，避免污染用户数据与模型输出）
 * - MutationObserver 监听新增节点（SSE 流式输出、列表刷新等），防抖 60ms
 */

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "CODE", "PRE", "TEXTAREA", "KBD"]);
const zhCharRe = /[\u4e00-\u9fff]/;
const ATTRS = ["placeholder", "title", "aria-label"] as const;

/** 记录原始中文文案，切回中文时还原（否则 DOM 只能刷新后才恢复） */
const textOriginals = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Record<string, string>>();

/**
 * 仅做「整段精确匹配」：避免子串替换污染动态数据（文件名、数字、模型输出等）。
 * 允许前后空白保留，并支持少量带数字的固定句式。
 */
const EXACT_PATTERNS: Array<[RegExp, string]> = [
  [/^成员（(\d+)）$/, "Members ($1)"],
  [/^有效邀请（(\d+)）$/, "Active invites ($1)"],
  [/^共 (\d+) 条消息$/, "$1 messages"],
  [/^第 (\d+) \/ (\d+) 页 · 共 (\d+) 人$/, "Page $1 / $2 · $3 people"],
  [/^第 (\d+) \/ (\d+) 页 · 共 (\d+) 条( · 加载中\.\.\.)?$/, "Page $1 / $2 · $3 records$4"],
  [/^第 (\d+) \/ (\d+) 页 \/ 共 (\d+) 条$/, "Page $1 / $2 · $3 records"],
  [/^第 (\d+) \/ (\d+) 页$/, "Page $1 / $2"],
  [/^第 (\d+) \/ (\d+) 页 · 加载中\.\.\.$/, "Page $1 / $2 · loading..."],
  [/^· 登录于 (.+)$/, "· Signed in $1"],
  [/^· 最近活跃 (.+)$/, "· Last active $1"],
  [/^共 (\d+) 名成员$/, "$1 members"],
  [/^租户视图（共 (\d+) 个）$/, "Tenants ($1)"],
  [/^用户管理（共 (\d+) 人）$/, "Users ($1)"],
  [/^操作审计日志（共 (\d+) 条）$/, "Audit logs ($1 records)"],
  [/^已注册工具 \((\d+)\)$/, "Registered tools ($1)"],
  [/^知识库列表 \((\d+)\)$/, "Knowledge bases ($1)"],
  [/^（筛选 (\d+)\/(\d+)）$/, "(filtered $1/$2)"],
  [/^「(.+)」文档列表$/, "\"$1\" documents"],
  [/^(\d+) 秒$/, "$1 s"],
  [/^已等待 (\d+) 秒$/, "Waiting $1 s"],
  [/^(\d+) 个分片$/, "$1 chunks"],
  [/^共 (\d+) 个分片$/, "$1 chunks total"],
  [/^已向量化 (\d+) 个分片$/, "$1 chunks vectorized"],
  [/^(\d+) 份文档$/, "$1 documents"],
  [/^(\d+) 个文件$/, "$1 files"],
  [/^(\d+) 个文档$/, "$1 documents"],
  [/^(\d+) 个文档 · 分块 (\d+)\/(\d+)$/, "$1 documents · chunks $2/$3"],
  [/^(\d+) 个知识库$/, "$1 KBs"],
  [/^展开全部 (\d+) 条设备记录$/, "Show all $1 device sessions"],
  [/^(\d+) 条标注$/, "$1 annotations"],
  [/^Top-(\d+) · (\d+) 题$/, "Top-$1 · $2 questions"],
  [/^完成 (\d+)\/(\d+)$/, "$1/$2 done"],
  [/^（(\d+) 个工具已禁用）$/, " ($1 tools disabled)"],
  [/^已禁用 (\d+)$/, "$1 disabled"],
  [/^已注销其他 (\d+) 个设备会话$/, "Signed out $1 other device session(s)"],
  [/^已清理 (\d+) 条超过 30 天未活跃的命令行\/API 会话$/, "Cleaned up $1 CLI/API session(s) inactive for 30+ days"],
  [/^将注销除当前设备外的其他 (\d+) 个登录会话，其他设备需重新登录。$/, "Sign out the other $1 session(s) except this device? Other devices will need to sign in again."],
  [/^将批量删除超过 30 天未活跃的命令行\/API 客户端会话（当前共 (\d+) 条命令行记录），当前浏览器设备不受影响。$/, "Delete CLI/API sessions inactive for 30+ days (currently $1 CLI records); this browser is unaffected."],
  [/^确定注销「(.+)」的登录会话吗？该设备需要重新登录。$/, "Sign out the session for \"$1\"? That device will need to sign in again."],
  [/^确定要吊销「(.+)」吗？使用该 Key 的接入将立即失效。$/, "Revoke \"$1\"? Integrations using this key stop working immediately."],
  [/^确定要永久删除已吊销的「(.+)」吗？仅删除记录，不影响其他 Key。$/, "Permanently delete revoked key \"$1\"? Only the record is removed; other keys are unaffected."],
  [/^吊销 (.+)$/, "Revoke $1"],
  [/^删除已吊销的 Key (.+)$/, "Delete revoked key $1"],
  [/^选择头像 (.+)$/, "Choose avatar $1"],
  [/^最近使用 (.+)$/, "Last used $1"],
  [/^· 团队角色：(.+)$/, "· Team role: $1"],
  [/^· 全局角色：(.+)$/, "· Global role: $1"],
  [/^(\d+) 个自定义头$/, "$1 custom headers"],
  [/^(\d+)s 超时$/, "$1s timeout"],
  [/^· 文档 #(\d+)$/, "· Document #$1"],
  [/^· 创建于 (.+)$/, "· Created $1"],
  [/^· 期望 \[(.+)\]$/, "· Expected [$1]"],
  [/^· 第 (\d+) 片$/, "· Chunk $1"],
  [/^· 点击空白遮罩或按 Esc 也可关闭$/, "· Click the backdrop or press Esc to close"],
  [/^第 (\d+) 块$/, "Chunk $1"],
  [/^分块 (\d+)\/(\d+)$/, "Chunks $1/$2"],
  [/^分块 (\d+)\/(\d+) 加载中$/, "Loading chunks $1/$2"],
  [/^分块重叠需在 0–(\d+) 之间$/, "Chunk overlap must be between 0 and $1"],
  [/^分块重叠（字符，0–(\d+)）$/, "Chunk overlap (chars, 0–$1)"],
  [/^已用 (\d+)s · ([\d.]+)MB\/s$/, "Used $1s · $2MB/s"],
  [/^预计剩余约 (\d+)s$/, "Est. $1s left"],
  [/^· 预计剩余约 (\d+)s$/, " · Est. $1s left"],
  [/^第 (\d+)\/(\d+) 片$/, "Part $1/$2"],
  [/^第 (\d+)\/(\d+) 片 · 第 (\d+)\/3 次重试$/, "Part $1/$2 · retry $3/3"],
  [/^第 (\d+)\/(\d+) 片 · 第 (\d+)\/3 次失败，正在自动重试\.\.\.$/, "Part $1/$2 · attempt $3/3 failed, retrying automatically..."],
  [/^第 (\d+)\/(\d+) 片…$/, "Part $1/$2…"],
  [/^(\d+)\/(\d+) 个分片（(\d+)%） · 预计剩余约 (\d+)s$/, "$1/$2 chunks ($3%) · Est. $4s left"],
  [/^(\d+)\/(\d+) 个分片（(\d+)%）$/, "$1/$2 chunks ($3%)"],
  [/^约剩 (\d+) 分钟$/, "About $1 min left"],
  [/^约剩 (\d+) 秒$/, "About $1 s left"],
  [/^上传中 (\d+)\/(\d+)（(\d+)%） · ([\d.]+)\/([\d.]+)MB$/, "Uploading $1/$2 ($3%) · $4/$5MB"],
  [/^准备上传「(.+)」（([\d.]+)MB，共 (\d+) 片）\.\.\.$/, "Preparing \"$1\" ($2MB, $3 parts)..."],
  [/^「(.+)」上传成功，正在解析与切片$/, "\"$1\" uploaded — parsing and chunking"],
  [/^「(.+)」分片上传成功，正在解析与切片$/, "\"$1\" chunks uploaded — parsing and chunking"],
  [/^「(.+)」上传失败：(.+)$/, "\"$1\" upload failed: $2"],
  [/^「(.+)」分片上传失败：(.+)$/, "\"$1\" chunk upload failed: $2"],
  [/^「(.+)」是不支持的格式（(.+)），已跳过（支持 pdf\/docx\/txt\/md\/csv\/json）$/, "\"$1\" has an unsupported format ($2), skipped (supported: pdf/docx/txt/md/csv/json)"],
  [/^「(.+)」是空文件（0 字节），请重新选择$/, "\"$1\" is an empty file (0 bytes), please reselect"],
  [/^「(.+)」超过 100MB 上限，已跳过$/, "\"$1\" exceeds the 100MB limit and was skipped"],
  [/^「(.+)」状态下暂无文档$/, "No documents in \"$1\" status"],
  [/^「(.+)」已开始重建索引$/, "\"$1\" reindex started"],
  [/^「(.+)」已覆盖更新为 v(\d+)，正在重建索引$/, "\"$1\" overwritten as v$2, reindexing"],
  [/^「(.+)」已重新提交处理$/, "\"$1\" resubmitted for processing"],
  [/^已取消「(.+)」的处理$/, "Processing of \"$1\" cancelled"],
  [/^已取消上传「(.+)」$/, "Upload of \"$1\" cancelled"],
  [/^已取消上传（已完成 (\d+)\/(\d+) 个文件）$/, "Upload cancelled ($1/$2 files completed)"],
  [/^已开始下载「(.+)」（保存至浏览器默认下载目录）$/, "Downloading \"$1\" (saved to browser download folder)"],
  [/^已存在同名知识库「(.+)」，请更换名称$/, "A knowledge base named \"$1\" already exists — use another name"],
  [/^知识库「(.+)」创建成功$/, "Knowledge base \"$1\" created"],
  [/^知识库「(.+)」已删除$/, "Knowledge base \"$1\" deleted"],
  [/^文档「(.+)」已删除$/, "Document \"$1\" deleted"],
  [/^没有匹配「(.+)」的文档$/, "No documents match \"$1\""],
  [/^已移动 (\d+) 份文档$/, "Moved $1 document(s)"],
  [/^已删除 (\d+) 份文档$/, "Deleted $1 document(s)"],
  [/^已提交 (\d+) 份文档重建索引，可在状态列查看进度$/, "Submitted $1 document(s) for reindexing — check progress in Status"],
  [/^已导出 (\d+) 条文档记录（(.+)）$/, "Exported $1 document records ($2)"],
  [/^(?:将选中的 )?(\d+) 份文档移动到目标知识库，分块与向量索引一并迁移。$/, "$1 document(s) will be moved to the target knowledge base with chunks and vectors."],
  [/^将删除知识库「(.+)」及其全部文档、分块与向量索引，此操作不可恢复。$/, "Delete knowledge base \"$1\" with all documents, chunks and vectors? This cannot be undone."],
  [/^将删除选中的 (\d+) 份文档及其分块与向量索引：(.+)。此操作不可恢复。$/, "Delete $1 selected document(s) with chunks and vectors: $2. This cannot be undone."],
  [/^确定要删除文档「(.+)」吗？其分块与向量索引将一并删除。$/, "Delete document \"$1\"? Its chunks and vectors will be removed too."],
  [/^知识库中已存在同名文档「(.+)」。是否用本次上传覆盖为新版本（版本号 \+1，旧分块将被重建）？$/, "A document named \"$1\" already exists. Overwrite it with this upload as a new version (+1, old chunks rebuilt)?"],
  [/^已导出 (\d+) 条审计记录：(.+)（浏览器默认下载目录）$/, "Exported $1 audit records: $2 (browser download folder)"],
  [/^已导出近 (\d+) 天用量趋势（(.+)，浏览器默认下载目录）$/, "Exported usage trends for the last $1 days ($2, browser download folder)"],
  [/^批量操作完成：成功 (\d+) 个$/, "Batch complete: $1 succeeded"],
  [/^用户「(.+)」已删除$/, "User \"$1\" deleted"],
  [/^用户「(.+)」角色已更新为 (.+)$/, "User \"$1\" role updated to $2"],
  [/^用户「(.+)」已(.+)$/, "User \"$1\" $2"],
  [/^租户 #(\d+) 已删除，清理 (\d+) 个账号$/, "Tenant #$1 deleted; cleaned up $2 account(s)"],
  [/^正在加载「(.+)」用量统计，请稍候\.\.\.$/, "Loading usage stats for \"$1\"..."],
  [/^「(.+)」的临时密码如下，建议要求该用户登录后立即修改密码：$/, "\"$1\" temporary password below — ask the user to change it after signing in:"],
  [/^禁用后用户「(.+)」将立即无法登录，现有登录状态也会失效。$/, "Disabling \"$1\" blocks sign-in immediately and revokes existing sessions."],
  [/^将把用户「(.+)」的密码重置为一次性临时密码，该用户当前登录会话可能需要重新登录。此操作会立即生效并写入审计日志。$/, "Reset \"$1\" password to a one-time temp password? Existing sessions may need to sign in again. Takes effect immediately and is audit-logged."],
  [/^将删除用户「(.+)」及其个人会话、API Key、评估与 Traces。若其为租户最后一名成员，将同时清理该租户知识库与工具。此操作不可恢复。$/, "Delete user \"$1\" and their chats, API keys, evaluations and traces? If they are the last tenant member, tenant KBs and tools are also removed. This cannot be undone."],
  [/^确定将用户「(.+)」的全局角色从「(.+)」调整为「(.+)」吗？(.*)$/, "Change global role of \"$1\" from \"$2\" to \"$3\"? $4"],
  [/^将对选中的 (\d+) 个用户执行「(.+)」操作。(.*)$/, "Apply \"$2\" to $1 selected user(s). $3"],
  [/^将永久删除租户 #(\d+)（所有者：(.+)，成员 (\d+) 人，知识库 (\d+) 个）的全部账号与租户数据，包括知识库、文档、会话、工具、评估与审计记录，不可恢复。请输入租户 ID 确认。$/, "Permanently delete tenant #$1 (owner: $2, $3 members, $4 KBs) and all tenant data including KBs, documents, chats, tools, evaluations and audit logs. Cannot be undone. Type the tenant ID to confirm."],
  [/^删除租户 #(\d+)$/, "Delete tenant #$1"],
  [/^已跳过：(.+)$/, "Skipped: $1"],
  [/^工具「(.+)」已更新$/, "Tool \"$1\" updated"],
  [/^工具「(.+)」已注销$/, "Tool \"$1\" deregistered"],
  [/^工具「(.+)」注册成功$/, "Tool \"$1\" registered"],
  [/^工具「(.+)」试运行(成功|失败)，结果已展示在面板中$/, "Tool \"$1\" test run $2 — result shown in the panel"],
  [/^工具「(.+)」试运行失败$/, "Tool \"$1\" test run failed"],
  [/^工具「(.+)」已(.+)$/, "Tool \"$1\" $2"],
  [/^正在测试端点，最多等待 (\d+) 秒\.\.\.$/, "Testing endpoint, waiting up to $1s..."],
  [/^试运行 \/ 健康检查（端点超时 (\d+) 秒）$/, "Test run / health check (endpoint timeout $1s)"],
  [/^试运行工具 (.+)$/, "Test tool $1"],
  [/^编辑 MCP 工具：(.+)$/, "Edit MCP tool: $1"],
  [/^编辑工具 (.+)$/, "Edit tool $1"],
  [/^确定要注销工具「(.+)」吗？Agent 将无法再调用该工具。$/, "Deregister tool \"$1\"? The Agent can no longer call it."],
  [/^成员「(.+)」角色已更新为(.+)$/, "Member \"$1\" role updated to $2"],
  [/^已移除成员「(.+)」$/, "Removed member \"$1\""],
  [/^已重置「(.+)」的登录密码，其现有会话已失效$/, "Reset password for \"$1\"; existing sessions revoked"],
  [/^已将所有者转让给「(.+)」，你已调整为管理员$/, "Ownership transferred to \"$1\"; you are now an admin"],
  [/^已退出当前团队并恢复为个人租户$/, "Left the team and restored to a personal tenant"],
  [/^确定将「(.+)」的团队角色从「(.+)」调整为「(.+)」吗？(.*)$/, "Change team role of \"$1\" from \"$2\" to \"$3\"? $4"],
  [/^将把「(.+)」移出当前团队并恢复为个人租户。其在团队内的会话将不再可见，团队知识库与工具保留。$/, "Remove \"$1\" from the team and restore them to a personal tenant? Their team conversations become hidden; team KBs and tools remain."],
  [/^撤销后邀请码「(.+)」立即失效，已加入的成员不受影响。$/, "Revoking invite \"$1\" takes effect immediately; joined members are unaffected."],
  [/^确定将租户所有权转让给「(.+)」吗？(.*)$/, "Transfer tenant ownership to \"$1\"? $2"],
  [/^共 (\d+) 名成员$/, "$1 members"],
  [/^转让所有权给 (.+)$/, "Transfer ownership to $1"],
  [/^将所有权转让给 (.+)$/, "Transfer ownership to $1"],
  [/^撤销邀请码$/, "Revoke invite"],
  [/^删除租户$/, "Delete tenant"],
  [/^登录中\.\.\. 已等待 (\d+) 秒$/, "Signing in... waiting $1s"],
  [/^注册中\.\.\. 已等待 (\d+) 秒$/, "Registering... waiting $1s"],
  [/^提交中\.\.\. 已等待 (\d+) 秒$/, "Submitting... waiting $1s"],
  [/^服务响应较慢（可能是首次冷启动，约需 30–60 秒），已等待 (\d+) 秒，正在继续处理，请勿关闭页面\.\.\.$/, "Slow response (possibly cold start, about 30–60s); waited $1s and still processing — please keep this page open..."],
  [/^服务响应较慢（可能是首次冷启动），正在继续等待，请勿关闭页面\.\.\.$/, "Slow response (possibly cold start); still waiting — please keep this page open..."],
  [/^确定删除评估用例「(.+)」吗？删除后无法恢复。$/, "Delete evaluation case \"$1\"? This cannot be undone."],
  [/^确定删除回归批次「(.+)」及其全部逐题结果吗？用于对比的基线数据将一并移除，且无法恢复。$/, "Delete batch \"$1\" and all per-question results? Comparison baseline data is removed too and cannot be restored."],
  [/^批量回归完成：(\d+) 条问题$/, "Batch regression complete: $1 questions"],
  [/^更新评估用例失败$/, "Failed to update evaluation case"],
  [/^已导出 (\d+) 条评估记录（(.+)），文件：(.+)（浏览器默认下载目录）$/, "Exported $1 evaluation records ($2) to $3 (browser download folder)"],
  [/^注意：本批次有 (\d+) 个期望分块 ID 已不存在（可能因文档重建\/删除失效）：(.+)。这些 ID 不会命中，建议更新评测集后重跑。$/, "Note: $1 expected chunk IDs in this batch no longer exist (invalidated by document rebuild/delete): $2. They can never match — update the eval set and re-run."],
  [/^该记录暂无分块标注，保存后将保持为空。$/, "No chunk annotations on this record; it stays empty after saving."],
  [/^删除批次 (.+)$/, "Delete batch $1"],
  [/^回归批次 (.+)$/, "Batch $1"],
  [/^对比 #(\d+)$/, "Compare #$1"],
  [/^基线 #(\d+)$/, "Baseline #$1"],
  [/^→ 对比 #(.+)$/, "→ Compare #$1"],
  [/^基线 #(.+)$/, "Baseline #$1"],
  [/^重置「(.+)」的登录密码$/, "Reset password for \"$1\""],
  [/^角色：(.+) · 过期：(.+)$/, "Role: $1 · Expires: $2"],
  [/^删除评估用例$/, "Delete evaluation case"],
  /* ===== v2.6.0 体验测试修复新增 ===== */
  [/^1 个分片$/, "1 chunk"],
  [/^1 个文档$/, "1 document"],
  [/^1 份文档$/, "1 document"],
  [/^1 个文件$/, "1 file"],
  [/^1 个知识库$/, "1 KB"],
  [/^· 链接有效期至 (.+)$/, "· Link expires $1"],
  [/^只读分享 · 共 (\d+) 条消息$/, "Read-only share · $1 message(s)"],
  [/^工具调用（(\d+)）$/, "Tool calls ($1)"],
  [/^\[(\d+)\] ([^·]+?) · 分块 #(\d+) · 相关度 ([\d.]+)$/, "[$1] $2 · Chunk #$3 · Relevance $4"],
  [/^\[(\d+)\] 分块 #(\d+) · 相关度 ([\d.]+)$/, "[$1] Chunk #$2 · Relevance $3"],
  [/^正在唤醒后端服务（首次冷启动约需 30–60 秒），已等待 (\d+) 秒，请勿关闭页面\.\.\.$/, "Waking up the backend (cold start takes about 30–60s); waited $1s — please keep this page open..."],
  [/^（已等待 (\d+) 秒）$/, "(waited $1s)"],
  [/^批量上传完成：成功 (\d+)\/(\d+) 个文件$/, "Batch upload complete: $1/$2 files succeeded"],
  [/^已导出 (\d+) 条文档记录（(.+)，时间列已标注为 (.+)）$/, "Exported $1 document records ($2; time column labeled $3)"],
  [/^「(.+)」文档列表（筛选 (\d+)\/(\d+)）$/, "\"$1\" documents (filtered $2/$3)"],
  [/^文档列表（筛选 (\d+)\/(\d+)）$/, "Documents (filtered $1/$2)"],
  [/^邀请邮件已发送至 (.+)$/, "Invite email sent to $1"],
  [/^邀请码已生成：(.+)（(.+)）$/, "Invite code created: $1 ($2)"],
  [/^邀请码已生成：(.+)$/, "Invite code created: $1"],
  [/^未找到与「(.+)」匹配的成员$/, "No members match \"$1\""],
  [/^调整 (.+) 的租户角色$/, "Change tenant role of $1"],
  [/^重置成员 (.+) 的密码$/, "Reset password for member $1"],
  [/^移除成员 (.+)$/, "Remove member $1"],
  [/^· 邮箱：(.+)$/, "· Email: $1"],
  [/^· 部门：(.+)$/, "· Department: $1"],
  [/^· 备注：(.+)$/, "· Note: $1"],
  [/^调用超时需在 1000 到 60000 毫秒之间，当前值：(.+)$/, "Timeout must be between 1000 and 60000 ms; current value: $1"],
  [/^启用工具 (.+)$/, "Enable tool $1"],
  [/^禁用工具 (.+)$/, "Disable tool $1"],
  [/^注销工具 (.+)$/, "Deregister tool $1"],
  [/^批量回归完成：(\d+) 条问题（知识库：(.+)）$/, "Batch regression complete: $1 questions (KB: $2)"],
  [/^已导出 (\d+) 条评估记录（(.+)，时间按本地时区 (.+)），文件：(.+)（浏览器默认下载目录）$/, "Exported $1 evaluation records ($2, local timezone $3) to $4 (browser download folder)"],
  [/^已导出 (\d+) 条审计记录（时间按本地时区 (.+)）：(.+)（浏览器默认下载目录）$/, "Exported $1 audit records (local timezone $2): $3 (browser download folder)"],
  [/^已导出 (\d+) 个用户（时间按本地时区 (.+)）：(.+)（浏览器默认下载目录）$/, "Exported $1 users (local timezone $2): $3 (browser download folder)"],
  [/^用户「(.+)」密码已重置为自定义密码$/, "Password reset to a custom password for \"$1\""],
  [/^(\d+) 分钟$/, "$1 min"],
  [/^调整 (.+) 的角色$/, "Change role of $1"],
  [/^选择用户 (.+)$/, "Select user $1"],
  [/^删除用户 (.+)$/, "Delete user $1"],
  [/^将重置用户「(.+)」的密码，该用户当前登录会话可能失效。此操作立即生效并写入审计日志。$/, "Reset password for \"$1\"? Current sessions may become invalid. Takes effect immediately and is audit-logged."],
  [/^用户「(.+)」的密码已更新为自定义密码，请通知该用户使用新密码登录。$/, "Password for \"$1\" has been updated to the custom password — ask the user to sign in with it."],
  [/^标签最多 16 个字符（当前 (\d+) 个），请缩短后保存$/, "Tag can be at most 16 characters (currently $1) — shorten it before saving"],
  [/^对话 #(\d+)$/, "Conversation #$1"],
  [/^文件夹「(.+)」已创建$/, "Folder \"$1\" created"],
  [/^文件夹已重命名为「(.+)」$/, "Folder renamed to \"$1\""],
  [/^文件夹「(.+)」已删除，其中的会话已移出$/, "Folder \"$1\" deleted; its conversations were ungrouped"],
  [/^(\d+) 个工具可用（内置 (\d+) · MCP (\d+)，已禁用 (\d+)）$/, "$1 tools available (built-in $2 · MCP $3, $4 disabled)"],
  [/^(\d+) 个工具可用（内置 (\d+) · MCP (\d+)）$/, "$1 tools available (built-in $2 · MCP $3)"],
  [/^浏览器拦截了打印窗口，已改为下载打印版文件 (.+)；在浏览器中打开后按 Ctrl\+P 即可另存为 PDF$/, "The browser blocked the print popup, so the print-ready file $1 was downloaded instead; open it and press Ctrl+P to save as PDF"],
  [/^已导出 (.+)（已保存到浏览器默认下载目录）$/, "Exported $1 (saved to browser download folder)"],
  [/^共 (\d+) 个最近 30 天内创建的登录会话（每页显示 (\d+) 条，可分类筛选并翻页查看）；更早创建的会话不再显示。$/, "$1 sign-in sessions created in the last 30 days (showing $2 per page; filter by type and page through); older sessions are no longer shown."],
  [/^IP (.+) · 最近活跃 (.+) · 登录于 (.+)$/, "IP $1 · Last active $2 · Signed in $3"],
  [/^租户 ID：(.+)$/, "Tenant ID: $1"],
  [/^展开完整返回（(\d+) 字符）$/, "Show full response ($1 chars)"],
  [/^文档 #(\d+)$/, "Document #$1"],
  [/^· 第 (\d+) 块$/, "· Chunk $1"],
  [/^会话 #(\d+)$/, "Conversation #$1"],
  [/^（(\d+) 维）$/, " ($1 dims)"],
  [/^阈值 ([\d.]+)$/, "Threshold $1"],
  [/^权重 向量 ([\d.]+) \/ 词法 ([\d.]+)$/, "Weights: vector $1 / lexical $2"],
  [/^嵌入 (.+)（(\d+) 维）$/, "Embedding $1 ($2 dims)"],
  [/^嵌入 (.+)$/, "Embedding $1"],
  [/^重排 外部重排$/, "Rerank: external"],
  [/^重排 词法兜底$/, "Rerank: lexical fallback"],
  [/^命中 (\d+)\/(\d+)$/, "Hits $1/$2"],
  [/^(\d+) 字符 · 约 (\d+) tokens$/, "$1 chars · about $2 tokens"],
  [/^(\d+) 字符$/, "$1 chars"],
  [/^服务端标记：(\d+) tokens$/, "Server marker: $1 tokens"],
  [/^(.+)（点击查看分块与重排详情）$/, "$1 (click to view chunks & rerank details)"],
  [/^用户「(.+)」的临时密码如下，建议要求该用户登录后立即修改密码：$/, "Temporary password for \"$1\" below — ask the user to change it after signing in:"],
  [/^启用后用户「(.+)」可正常登录并访问其租户数据。$/, "After enabling, \"$1\" can sign in and access their tenant data."],
  [/^已为用户「(.+)」生成临时密码$/, "Generated a temporary password for \"$1\""],
  [/^确定取消分享「(.+)」吗？取消后旧分享链接立即失效，访问者将无法再查看。$/, "Revoke share \"$1\"? The old link stops working immediately and visitors can no longer view it."],
  [/^确定取消当前会话的分享吗？取消后旧分享链接立即失效，访问者将无法再查看。$/, "Revoke this conversation's share? The old link stops working immediately and visitors can no longer view it."],
  /* ===== v2.7.0 术语统一（分块 / 分段）===== */
  [/^(\d+) 个分块$/, "$1 chunks"],
  [/^共 (\d+) 个分块$/, "$1 chunks total"],
  [/^已向量化 (\d+) 个分块$/, "$1 chunks vectorized"],
  [/^1 个分块$/, "1 chunk"],
  [/^(\d+)\/(\d+) 个分块（(\d+)%） · 预计剩余约 (\d+)s$/, "$1/$2 chunks ($3%) · Est. $4s left"],
  [/^(\d+)\/(\d+) 个分块（(\d+)%）$/, "$1/$2 chunks ($3%)"],
  [/^「(.+)」上传成功，正在解析与分块$/, "\"$1\" uploaded — parsing and chunking"],
  [/^「(.+)」分段上传成功，正在解析与分块$/, "\"$1\" parts uploaded — parsing and chunking"],
  [/^「(.+)」分段上传失败：(.+)$/, "\"$1\" part upload failed: $2"],
  [/^向量权重 ([\d.]+) · 词法权重 ([\d.]+)$/, "Vector weight $1 · Lexical weight $2"],
  [/^熔断冷却中（剩余 (\d+) 秒）$/, "Circuit cooling ($1s remaining)"],
  [/^已运行 (\d+) 小时 (\d+) 分$/, "Running for $1h $2m"],
  [/^已运行 (\d+) 分钟$/, "Running for $1 min"],
  [/^共检测到 (\d+) 条悬空\/孤儿数据$/, "Detected $1 orphan / dangling items"],
  [/^当前关联：(\d+) 个会话 · (\d+) 条评估 · (\d+) 个评估批次 · (\d+) 条链路记录$/, "Currently linked: $1 conversations · $2 evaluations · $3 evaluation batches · $4 traces"],
  [/^该用户属于租户 #(\d+)，会话治理仅可管理您所属租户（#(\d+)）下的会话$/, "User belongs to tenant #$1; governance only manages conversations in your tenant (#$2)"],
  [/^会话治理 · (.+)（ID (\d+)）$/, "Conversation governance · $1 (ID $2)"],
  [/^确定删除会话「(.+)」（#(\d+)）吗？该会话及其全部消息记录将被永久删除，操作会记录审计日志。$/, "Delete conversation \"$1\" (#$2)? The conversation and all its messages will be permanently deleted and audited."],
  /* ===== v2.8.0 ===== */
  [/^当前到期时间：(.+)（保持不变则不提交修改）$/, "Current expiry: $1 (unchanged unless edited)"],
  [/^冷却剩余 (\d+)s$/, "Cooldown $1s left"],
  [/^选择知识库 (.+)$/, "Select knowledge base $1"],
  [/^知识库名称（重命名 (.+)）$/, "Knowledge base name (rename $1)"],
  [/^知识库列表加载失败$/, "Failed to load knowledge bases"],
];

/** 片段两侧的标点/空白（用于 JSX 文本被插值切成片段时仍能命中文案） */
const EDGE_RE = /^([\s·•:：,，.。;；|/()（）\-—]*)([\s\S]*?)([\s·•:：,，.。;；|/()（）\-—]*)$/;

function lookupCore(core: string): string | null {
  const exact = ZH_EN[core];
  if (exact !== undefined) return exact;
  for (const [pattern, replacement] of EXACT_PATTERNS) {
    if (pattern.test(core)) return core.replace(pattern, replacement);
  }
  return null;
}

function replaceZh(value: string): string {
  if (!zhCharRe.test(value)) return value;
  const leadMatch = value.match(/^\s*/);
  const trailMatch = value.match(/\s*$/);
  const lead = leadMatch ? leadMatch[0] : "";
  const trail = trailMatch ? trailMatch[0] : "";
  const core = value.slice(lead.length, value.length - trail.length);
  if (!core) return value;
  const direct = lookupCore(core);
  if (direct !== null) return `${lead}${direct}${trail}`;
  const edge = core.match(EDGE_RE);
  if (edge) {
    const [, pre, inner, post] = edge;
    if (inner && inner !== core) {
      const innerTranslated = lookupCore(inner);
      if (innerTranslated !== null) return `${lead}${pre}${innerTranslated}${post}${trail}`;
    }
  }
  return value;
}

function translateElementAttributes(el: Element) {
  for (const attr of ATTRS) {
    const v = el.getAttribute(attr);
    if (v && zhCharRe.test(v)) {
      let record = attrOriginals.get(el);
      if (!record) {
        record = {};
        attrOriginals.set(el, record);
      }
      if (record[attr] === undefined) {
        record[attr] = v;
      }
      const source = record[attr];
      const translated = replaceZh(source);
      if (translated !== v) el.setAttribute(attr, translated);
    }
  }
}

function shouldSkip(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (cur.hasAttribute("data-no-i18n")) return true;
    if (SKIP_TAGS.has(cur.tagName)) return true;
    cur = cur.parentElement;
  }
  return false;
}

function walkText(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const toTranslate: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    const value = node.nodeValue ?? "";
    if (zhCharRe.test(value)) toTranslate.push(node as Text);
    node = walker.nextNode();
  }
  for (const textNode of toTranslate) {
    const parent = textNode.parentElement;
    if (!parent || shouldSkip(parent)) continue;
    const current = textNode.nodeValue ?? "";
    // 记录/更新原始中文（React 重新渲染写入新中文时同步更新，避免还原成旧文案）
    if (!textOriginals.has(textNode) || (textOriginals.get(textNode) !== current && zhCharRe.test(current))) {
      textOriginals.set(textNode, current);
    }
    const source = textOriginals.get(textNode) ?? current;
    const translated = replaceZh(source);
    if (translated !== current) {
      textNode.nodeValue = translated;
    }
  }
}

/** 切回中文：把翻译过的文本节点与属性还原为原始中文 */
function restoreOriginals(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node as Text;
    const original = textOriginals.get(text);
    if (original !== undefined && text.nodeValue !== original) {
      text.nodeValue = original;
    }
    node = walker.nextNode();
  }
  if (root instanceof Element) {
    const els: Element[] = [root, ...Array.from(root.querySelectorAll("*"))];
    for (const el of els) {
      const record = attrOriginals.get(el);
      if (!record) continue;
      for (const attr of ATTRS) {
        if (record[attr] !== undefined) el.setAttribute(attr, record[attr]);
      }
    }
  }
}

function translateAttributes(root: Node) {
  if (!(root instanceof Element)) return;
  const els: Element[] = [root, ...Array.from(root.querySelectorAll("*"))];
  for (const el of els) {
    if (shouldSkip(el)) continue;
    translateElementAttributes(el);
  }
}

/** 记录原始中文标题，切回中文时还原 */
let titleOriginal = "";
let titleTranslated = "";

function applyDocumentMeta(language: "zh" | "en") {
  if (typeof document === "undefined") return;
  document.documentElement.lang = language === "en" ? "en" : "zh-CN";
  const current = document.title;
  if (language === "en") {
    if (!current || !zhCharRe.test(current)) return;
    if (current !== titleTranslated) {
      titleOriginal = current;
      titleTranslated = replaceZh(current);
    }
    if (titleTranslated !== current) document.title = titleTranslated;
  } else if (titleTranslated && current === titleTranslated && titleOriginal) {
    document.title = titleOriginal;
    titleTranslated = "";
  }
}

export function AutoTranslate() {
  const language = useWorkspaceStore((s) => s.language);

  // 工作台之外的页面（如帮助页）不会执行 store 的语言水合，这里直接兜底同步
  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = localStorage.getItem("nexusrag_lang");
    const effective: "zh" | "en" = stored === "en" ? "en" : "zh";
    if (effective !== useWorkspaceStore.getState().language) {
      useWorkspaceStore.getState().setLanguage(effective);
    }
  }, []);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    applyDocumentMeta(language);
    if (language !== "en") {
      // 切回中文：还原被替换的 DOM 文案，无需刷新页面
      restoreOriginals(document.body);
      document.documentElement.removeAttribute("data-lang");
      return;
    }

    // 立即全量翻译当前已渲染页面（layout effect 在绘制前完成，避免闪变）
    walkText(document.body);
    translateAttributes(document.body);
    document.documentElement.setAttribute("data-lang", "en");

    let timer: number | null = null;
    const pending = new Set<Node>();

    const flush = () => {
      timer = null;
      for (const node of pending) {
        if (node.nodeType === Node.TEXT_NODE) {
          const parent = (node as Text).parentElement;
          if (parent && !shouldSkip(parent)) {
            const text = node as Text;
            const current = text.nodeValue ?? "";
            if (
              !textOriginals.has(text) ||
              (textOriginals.get(text) !== current && zhCharRe.test(current))
            ) {
              textOriginals.set(text, current);
            }
            const source = textOriginals.get(text) ?? current;
            const translated = replaceZh(source);
            if (translated !== current) text.nodeValue = translated;
          }
          continue;
        }
        if (!(node instanceof Element)) continue;
        if (shouldSkip(node)) continue;
        walkText(node);
        translateAttributes(node);
      }
      pending.clear();
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "characterData" && m.target) {
          pending.add(m.target);
          continue;
        }
        for (const n of m.addedNodes) pending.add(n);
        if (m.type === "attributes") pending.add(m.target);
      }
      if (timer === null) {
        timer = window.setTimeout(flush, 60);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title", "aria-label"],
    });

    // 路由切换时 Next.js 可能把 document.title 重写回中文元数据，监听 head 同步翻译
    const headObserver = new MutationObserver(() => {
      applyDocumentMeta(language);
    });
    headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });

    return () => {
      observer.disconnect();
      headObserver.disconnect();
      if (timer !== null) window.clearTimeout(timer);
      document.documentElement.removeAttribute("data-lang");
    };
  }, [language]);

  return null;
}
