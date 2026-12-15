# NexusRAG v2.4.0 交付报告

> 对应输入：2026-12-15《企业级智能知识库与 Agent 问答平台（NexusRAG v2.3.0）体验测试报告》（桌面 1440×900 + 移动 390×844）
> 优先级：答案正确性 → 静默失败 → 体验一致性；本轮修复 5 项高优先级、绝大多数中/低优先级问题与可落地的缺失能力。

## 一、高优先级问题处置

| 编号 | 报告问题 | 处置 | 变更点 |
| --- | --- | --- | --- |
| 高-1 | 重新生成/重试导致用户消息重复追加 | 已修复 | 前端从被重试的助手消息位置截断并重建；后端 `ConversationService.saveAssistantMessage(..., replaceLast)` 在重试场景复用最后一条 assistant 消息；流式重试期间历史加载排除尾部 assistant，避免重复上下文 |
| 高-2 | 移动端知识库文档行操作按钮被挤压/溢出 | 已修复 | 文档行改为移动端纵向堆叠（`flex-col sm:flex-row`）、文件名允许换行显示、右侧状态与操作区可换行；表格/卡片不再横向挤压 |
| 高-3 | 重建索引/覆盖文档后评测期望分块 ID 悬空 | 已修复 | 重建索引与同名覆盖改为按 `(doc_id, chunk_index)` 原地更新保留 chunk ID，仅清理多余尾部分块；批量回归执行与批次明细返回 `staleExpectedChunkIds` / `stale`；批次对比增加 `baselineId` / `compareId` 与逐题 `items`（improved/regressed/same/added/removed）；前端批次明细展示失效期望 ID，运行后提示失效数量 |
| 高-4 | 忘记密码链路断裂（注册无邮箱、无成员重置入口） | 已修复 | 注册支持可选邮箱（≤128 + 格式校验并落库）；登录显式更新 `last_login_at`；忘记密码接口区分已发信/未配置邮件/发送失败/未绑定邮箱并引导团队重置；新增 `PUT /api/tenant/members/{id}/password`（所有者/管理员重置成员密码、校验强度、吊销该成员会话、写审计日志）；团队页新增「重置密码」弹窗；登录/找回/帮助/团队文案闭环 |
| 高-5 | 英文模式子串替换污染动态数据 | 已修复 | `AutoTranslate` 改为整段精确匹配（保留前后空白）+ 固定带数字句式模式（成员/邀请/消息/页码/秒/分片/文档/文件计数）；不再对动态数据做子串替换；切回中文仍即时还原原文 |

## 二、中优先级问题处置

| 报告项 | 处置 | 变更点 |
| --- | --- | --- |
| MCP 工具 GET 方法报错、参数未拼接/编码、错误信息不明确 | 已修复 | GET 仅发送自定义头不设 Content-Type；参数按 UTF-8 编码拼接 query；捕获 HTTP 状态并返回本地化错误 + 上游响应摘要（≤300 字）；400/405/422 提示检查方法与 JSON-RPC 格式 |
| MCP 工具注册页缺少调用协议说明 | 已修复 | 注册表单补充 POST JSON-RPC 2.0 envelope 与 GET query 调用约定说明；帮助/错误文案同步 |
| 工具调用徽标显示内部包装名/结果过长 | 已修复 | `ChatController.onToolExecuted` 解包 `callMcpTool`，记录真实 `toolName` 与 `argumentsJson` |
| 停止生成后无重试入口 | 已修复 | 已停止消息显示「重试/重新生成」按钮与说明；空内容非错误状态也提供重试 |
| 回答泄露 `[身份设定]` 等内部提示词标记 | 已修复 | `ChatController` 增加内部标记清洗与流式安全截断（holdback），流结束冲刷剩余干净文本；持久化同样清洗 |
| 相关性阈值预设缺 0.20/0.25、勾选「仅引用」静默重置自定义阈值 | 已修复 | 新增 0.20 / 0.25 档位；仅引用开关保留当前自定义/服务端阈值；标签展示当前阈值来源 |
| 移动端问答输入框 placeholder 过长 | 已修复 | 缩短为「输入问题，Enter 发送」 |
| 分片上传进度信息不足、取消未清理服务端会话 | 已修复 | 进度展示百分比、已传/总大小、已用时间、速率、预计剩余时间、重试次数与失败重试状态；取消时调用 `DELETE /api/kb/{kbId}/uploads/{uploadId}` 清理会话 |
| 知识库弹窗 Esc/遮罩/无障碍语义 | 已修复 | 全局 Esc 同时关闭预览/分块编辑/移动弹窗；分块编辑与移动弹窗补充 `role="dialog"`、`aria-modal` 与遮罩点击关闭；重叠输入不再静默 clamp，超出 0–size/2 由校验提示 |
| 分享密码通过 GET 查询串传递、撤销无确认 | 已修复 | 新增 `POST /api/share/{token}/access` 在请求体传递密码（前端带密码时走 POST）；撤销单条/全部分享均先弹确认框 |
| 分享页工具调用原始 JSON 直出 | 已修复 | 工具调用改为 `<details>` 默认折叠，参数/结果截断（200 字）展示 |
| 邀请邮件状态、邮箱持久化与列表展示 | 已修复 | `tenant_invite` 增加 `email` 列；创建邀请校验邮箱、落库并返回 `emailSent` / `emailError`；前端显示发送中提示、失败原因、最近邀请卡片与邀请列表邮箱；`mailto:` 自动填入收件人 |
| 移除成员后人数统计残留 | 已修复 | 移除后本地扣减 `memberTotal` 并重新拉取（末页删除自动回退页码） |
| 最后登录显示 `-` | 已修复 | 登录成功显式写入 `last_login_at`；历史用户下次登录后即有值 |
| 邮箱长度校验不足 | 已修复 | 后端 `validateEmail` 限制 ≤128 并校验格式；注册/资料更新/邀请共用；前端 maxLength 与行内提示 |
| 昵称/头像保存后侧边栏与团队不更新 | 已修复 | 个人资料保存后同步 Zustand `nickname` / `avatar`；侧边栏展示头像 emoji/图片与昵称；团队列表展示头像与昵称；成员搜索支持昵称 |
| 团队页移动端表格与按钮挤压 | 已修复 | 成员表 `min-w-[720px]` 支持横向滑动并提示；邀请按钮禁止换行；重置/移除操作并排；侧边栏移动端宽度调至 280px 避免底部操作区挤压 |
| 检索调试 Traces 详情与分块元数据缺失 | 已修复 | 后端 `GET /api/traces` 补充 `chunkDetails`（kb/doc/分片序号/文件名/失效标记）与 `rerankScores`，新增 `GET /api/traces/{id}`；前端支持点击 Query 或「详情」弹窗查看，失效分块明确标注 |
| 批量对比仅有整体指标、无逐题差异与方向 | 已修复 | 批次对比返回基线/对比 ID 与逐题状态、Precision/MRR 差值、命中分块；前端标明基线 → 对比方向并列出逐题升降/新增/移除 |
| 帮助/首页/找回文案与实现不一致 | 已修复 | 首页改为三路检索（向量+全文+重排）、补 .txt、注册 CTA 直达 `?mode=register`；帮助补充分片上传 10–100MB 说明与完整找回路径；找回页与登录页提示团队所有者/管理员在「团队成员」重置 |
| 未登录跳转丢失返回路径、工作台壳闪现 | 已修复 | 未登录/401 跳转 `/login?redirect=<path+search>`；登录/注册成功按白名单相对路径跳回；布局在会话恢复或跳转期间显示 loading 占位，不渲染侧边栏与页面壳 |
| 注册流程错误重复/缺邮箱/等待反馈 | 已修复 | 注册新增可选邮箱与校验；顶部服务端错误 + 字段行内提示分开展示，去掉重复提示；已统一提交态与冷启动提示 |
| 健康检查冷启动返回 200 造成探测口径不一致 | 已修复 | `/api/health` 异常返回 HTTP 503（`status: DOWN`），正常返回 200 `UP` |
| 撤销分享/删除类操作缺少确认 | 已修复 | 分享撤销、文件夹删除、成员移除、角色调整、邀请撤销、API Key 吊销/删除、成员密码重置均有二次确认 |

## 三、低优先级与体验一致性

| 报告项 | 处置 | 变更点 |
| --- | --- | --- |
| 未认证接口返回空/HTML 而非 JSON | 已修复 | `SecurityConfig` 增加 401/403 JSON 错误体 `{code,message}` |
| 404 页面链接与标题 | 已修复 | 404 提供首页 / 登录注册 / 帮助入口，新增页面 metadata 标题 |
| `/register` 等入口 404 | 已修复 | 新增 `/register` 重定向页到 `/login?mode=register`；首页注册 CTA 全部使用注册模式 |
| 帮助页无语言切换 | 已修复 | 帮助页头部增加 中文 / EN 切换，与全站语言偏好同步 |
| 侧边栏文件夹删除无确认、重命名空标题静默退出 | 已修复 | 文件夹删除增加确认框（说明会话移至未分组）；重命名空标题提示「对话标题不能为空」并保持编辑 |
| 侧边栏移动端底部按钮挤压 | 已修复 | 移动端侧边栏宽度 280px（桌面保持 240px） |
| React hydration 告警 | 已缓解 | 根布局保留 `suppressHydrationWarning`；工作台会话恢复改为 loading 后才渲染壳，移除首屏登录态相关分支差异 |

## 四、仍未实现（后续迭代）

- 知识库级成员权限、文档回收站/历史版本恢复、会话归档、API Key 作用域/过期/轮换、通知中心、首次使用引导等结构性功能不在本轮范围。
- 邮件发送仍受 SMTP 环境限制：前端已明确展示「生成并发送中（最长约 15 秒）」与失败原因，不建议将邀请接口改为完全异步以免丢失发送结果。
- 英文模式业务页全量字典仍在渐进补齐：本轮保证动态数据与用户内容不被误替换。

## 五、构建与验证

- 前端：`npm run build` 与 `STATIC_EXPORT=true npm run build`（Next.js 静态导出 + TypeScript 类型检查）均通过，产物输出至 `frontend/out`。
- 后端：`mvn -q -DskipTests package` 通过。
- 部署（2026-12-15 20:00 commit `1385f8d` 推送 `origin/master`，Render `autoDeploy` 生效）：
  - 前端：Render 静态站 `nexusrag-app` 与 Vercel `rag-agent-platform-ten` 均已发布 v2.4.0（线上 layout chunk 含 `v2.4.0` 版本公告），`/register` 与 `/help` 均返回 200。
  - 后端：`rag-agent-backend` 已切换新版本——`POST /api/share/{token}/access` 对新路由返回 `{"code":404,"message":"分享链接无效或已取消"}`（旧版无该映射会返回资源不存在）；未登录访问 `/api/tenant/members` 返回统一 401 JSON；`/api/health` 返回 200 `UP`。
  - 说明：本轮已完成编译、静态导出与线上部署指纹验证；未使用测试账号执行云端浏览器端到端回归，上线后建议按测试报告路径复测移动端布局、邮件 SMTP 与流式问答。
- 变更文件：
  - 后端：`DocumentIngestService`、`KnowledgeBaseController`、`EvaluationController`、`ConversationService`、`ChatController`、`AuthController`、`TenantController`、`McpToolRegistry`、`ShareController`、`HealthController`、`SecurityConfig`、`TraceController`、`TraceService`、`schema.sql`
  - 前端：`kb`/`chat`/`team`/`settings`/`debug`/`tools`/`help`/`forgot`/`login`/`page`/`not-found`/`share`/`register`/`layout`、`Sidebar`、`AutoTranslate`、`api.ts`、`useWorkspaceStore.ts`
