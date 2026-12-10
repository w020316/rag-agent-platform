# NexusRAG v2.2.0 交付报告（遗留两项：完整 i18n + 邮件直发邀请）

- 版本：v2.2.0
- 日期：2026-12-10
- 核心提交：`12d1533 feat(v2.2.0)` + `60bb87a fix(mail)` + `7e1ed81 fix(mail)` + `6c780f4 fix(i18n)`
- 线上：https://nexusrag-app.onrender.com
- 后端：https://rag-agent-backend-4045.onrender.com
- 背景：完成 v2.1.0 交付报告遗留事项 1（完整英文国际化）与 2（邮件直发邀请）

## 一、完整英文国际化（缺失功能 #3）

### 实现方案：AutoTranslate 字典替换
- 5 个后台子代理逐页包裹字符串的原始方案**静默失败**（代理声称完成但未写任何文件），改用低风险集中方案：
  - [AutoTranslate.tsx](../frontend/src/components/AutoTranslate.tsx)：EN 模式下用 MutationObserver 对渲染 DOM 的文本节点与 `placeholder/title/aria-label` 做**最长匹配子串替换**（防抖 150ms，兼容 SSE 流式输出）。
  - 跳过 `code/pre/textarea/kbd` 与 `data-no-i18n` 子树——chat 消息气泡已标记 `data-no-i18n`，用户输入与模型输出**永不翻译**。
  - 字典：[i18n-text.ts](../frontend/src/lib/i18n-text.ts) + [i18n-text-long.ts](../frontend/src/lib/i18n-text-long.ts)，约 710 条 zh→en 映射（脚本从源码提取 944 条中文文案后人工翻译）。
  - 未收录文案自动回退中文，无裸 key、无缺译白屏、零逻辑改动。
- 挂载点：workspace layout（全工作台）+ help 页 + login 页；语言读取 store 并兜底 localStorage。
- **线上浏览器实测**：EN 模式下 /kb、/chat、/team 翻译覆盖率约 85-90%（截图已存档）；首轮发现的 12 处残留（分块/列表/高级/邀请步骤等）已补齐并部署（`6c780f4`）。历史对话标题等用户内容保持原文，属预期行为。
- 后续增量补齐只需在字典文件加条目，不改页面代码。

## 二、邮件直发邀请（缺失功能 #1）

### 功能实现（已上线，带优雅回退）
- 后端：[TenantController.java](../backend/src/main/java/com/ragagent/controller/TenantController.java) `CreateInviteReq` 新增可选 `email`；创建邀请后复用 `spring.mail` 通道直发邀请邮件（含邀请码/角色/有效期/链接），返回 `emailSent`；失败仅 warn 日志不阻断邀请创建。
- 前端：邀请表单新增「邮箱（可选）」输入 + 格式校验；`emailSent=true` 提示「邀请邮件已发送至 xxx」，失败提示复制链接。
- SMTP 配置（application.yml）：`MAIL_HOST/MAIL_PORT/MAIL_USERNAME/MAIL_PASSWORD/MAIL_SSL/MAIL_STARTTLS` 全环境变量化；连接/读写超时 10-15s（防 SMTP 不可达时请求无限挂起，初版曾挂 2 分钟）。

### SMTP 通道受阻过程与结论（重要）
| 尝试 | 结果 |
| --- | --- |
| QQ SMTP 直发（465 SSL / 587 STARTTLS，凭据已配置） | **失败**：`SocketTimeoutException: Connect timed out`——**Render 免费实例封锁出站端口 25/465/587**（官方 changelog 确认，付费实例可解） |
| Brevo（端口 2525 可用） | 注册被拒：不接受 @qq.com 邮箱注册 |
| SMTP2GO（端口 2525） | 要求自有域名邮箱注册 + 短信验证 |
| Mailjet（端口 2525，200 封/天） | **已注册并邮箱验证成功**，但业务验证（business verification）需人工审核，Ticket 4376529 审核通过前无法取得 API Key/Secret |

- **当前线上状态**：邀请功能完全可用（链接分享模式），API 探针验证 13s 内返回、`emailSent=false` 优雅回退；邮件直发待 SMTP 中继凭据。
- **恢复路径**（任一即可，配置仅需改 Render 环境变量）：
  1. Mailjet 审核通过（Ticket 4376529，通常数小时～数日）→ 设置 `MAIL_HOST=in-smtp.mailjet.org`、`MAIL_PORT=2525`、`MAIL_STARTTLS=true`、`MAIL_SSL=false`、`MAIL_USERNAME=<API Key>`、`MAIL_PASSWORD=<Secret Key>`；
  2. 或用户提供任一支持端口 2525 的 SMTP 服务（SendGrid/Mailgun 付费等）凭据。
- QQ 邮箱授权码已配置在 Render `MAIL_PASSWORD`（当前中继不可用所以未生效，替换中继后需同步替换为对应服务的密码）。

## 三、验证记录
- 前端 v2.2.0 已上线（bundle 含 i18n 字典特征串，浏览器 EN 模式实测三个页面）。
- 后端 `emailSent` 字段探针通过（快速返回 + 回退）。
- Render 日志确认 SMTP 失败根因为出站端口封锁（WARN 日志可观测）。

## 四、遗留
1. Mailjet 审核通过后配置环境变量并实测邮件直发（发一封真实邀请邮件确认收件）。
2. i18n 长尾文案继续按字典增量补齐（当前 ~90%）。
3. 帮助页/落地页等公开页在 EN 模式下的长文（help FAQ 已收录）如有遗漏按需补充。
