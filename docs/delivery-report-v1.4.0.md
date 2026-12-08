# NexusRAG 交付报告 v1.4.0 — 42 项体验测试问题全量修复

- 修复日期：2026-12-08
- Commit：`01f60d9`
- 线路：前端 Render 静态站 https://nexusrag-app.onrender.com（国内直连主线路）+ Vercel 备用；后端 https://rag-agent-backend-4045.onrender.com
- 验证：后端 `mvn compile + test` 全部通过；前端普通构建 + `STATIC_EXPORT=true` 静态导出均通过；线上探针验证见文末

---

## 一、A 类功能缺陷（5/5 已修复）

| # | 问题 | 修复方案 | 关键文件 |
|---|------|----------|----------|
| A1 | 回答正文 Markdown 完全未渲染 | 自研轻量 Markdown 渲染器 `MarkdownView`（纯 React 节点、零依赖、不使用 dangerouslySetInnerHTML 天然防 XSS），支持标题/加粗/斜体/行内代码/围栏代码块/表格/列表/引用块/链接；[n] 引用角标在 Markdown 文本中仍渲染为可点击溯源按钮 | `frontend/src/components/MarkdownView.tsx`、`chat/page.tsx` |
| A2 | 历史对话首次点击偶发不渲染 | 增加 `loadingHistory` 状态守卫（加载中显示"正在加载对话记录"而非欢迎页）；同时将上次会话 ID 持久化到 localStorage，刷新后自动恢复 | `chat/page.tsx`、`useWorkspaceStore.ts` |
| A3 | Agent 工具调用 kbId=0 与已选知识库脱节 | 双保险：① 提示词明确注入"当前 kbId=17，调用 getKnowledgeBaseStats 必须传 17"；② `TenantScopedTools` 收到 null/0 时自动兜底为会话所选 kbId | `ChatController.java` |
| A4 | 注册 MCP 工具成功但列表不刷新 | 注册成功后强制 `loadTools()` 以服务端数据为准刷新，并返回创建结果 + 成功 Toast | `tools/page.tsx` |
| A5 | Enter 发送疑似失效 | 输入框显式 `onKeyDown` 处理 Enter（不依赖浏览器隐式表单提交），兼容中文输入法（isComposing 判断）；文案补充 Shift+Enter 换行 | `chat/page.tsx` |

## 二、B 类显示与体验问题（7/7 已修复）

| # | 问题 | 修复方案 |
|---|------|----------|
| B6 | 主题不持久化、body class 脱节 | 主题升级为三态（浅色/深色/跟随系统）并持久化 localStorage；`<html>` 同步 dark class 与 CSS 变量；system 模式监听 `prefers-color-scheme` 变化 |
| B7 | 登录/注册切换字段保留不一致 | 切换时统一清空用户名+密码+确认密码，行为完全可预期 |
| B8 | Chunk 编号使用全局 ID | 检索链路全链路透传 `chunkIndex`，引用面板/调试页/预览抽屉统一显示"第 N 块"（文档内序号） |
| B9 | 工具调用面板无折叠 | 工具卡片默认折叠，标题栏显示调用名与异常标记，点击展开入参/返回详情 |
| B10 | 重新生成为追加而非替换 | 重新生成按 `truncateFrom` 截断旧回答后原子替换提交，同屏不再出现两份答案 |
| B11 | 复制/导出零反馈 | Toast 系统升级三态（error/success/info），复制、导出 MD/JSON 均有明确成功提示 |
| B12 | 原生 confirm() 割裂 | 新组件 `ConfirmDialog`：危险操作红色强调；删除知识库、注销账号、清空全部对话需输入指定文本二次确认 |

## 三、C 类安全与隔离问题（3/3 已修复）

| # | 问题 | 修复方案 |
|---|------|----------|
| C13 | MCP 工具注册中心未按租户隔离 | 注册中心重构为 `(tenantId, name)` 复合键：注册/列表/调用/注销全部租户维度；Agent 内建工具 listMcpTools/callMcpTool 同步租户化；schema 迁移清理存量 `api.example.com` 示例工具。验证标志位：第二账号应完全看不到第一账号的工具 |
| C14 | JWT 存 localStorage | 登录/注册后端签发 httpOnly Cookie（跨站场景 SameSite=None; Secure），JwtAuthFilter 优先 Authorization 头、其次 Cookie；前端登录后自动探测 Cookie 通道可用性（`GET /api/auth/me` 探测），不可用（如 Safari ITP 拦截跨站 Cookie）自动回退 localStorage header 模式并明确记录，兼顾企业最佳实践与浏览器兼容性 |
| C15 | 预置工具 get_weather 指向保留域 | schema 迁移自动删除 `api.example.com` 端点工具；配合 C13 租户隔离，历史 tenant-0 预置工具对所有用户不可见 |

## 四、缺失功能（14/14 已实现）

| # | 功能 | 实现 |
|---|------|------|
| M1 | 管理员控制台 | 新页面 `/admin`（侧边栏仅 admin 角色可见）：全局用量统计（用户/租户/KB/文档/分块/对话/消息/Traces/工具 10 项指标）、用户列表、一键重置用户密码（临时密码仅展示一次）；后端 `AdminController` + JWT role claim + 403 守卫 |
| M2 | 个人中心 | 新页面 `/settings`：修改邮箱、修改密码（校验原密码）、注销账号（级联删除全部数据 + 输入用户名二次确认） |
| M3 | 忘记密码 | 无邮件服务场景下的兜底：登录页提示联系管理员；管理员控制台提供"重置密码"生成随机临时密码 |
| M4 | 知识库高级配置 | KB 级分块参数：chunk_size（200–2000）/ chunk_overlap（0–size/2），创建与编辑均可配置，入库切片按 KB 配置执行 |
| M5 | 文档批量上传 | input multiple + 拖拽多文件，逐个上传并汇总"成功 N/M"结果；单个失败不阻塞批次 |
| M6 | 文档重新索引/失败重试 | 上传时原始文件留档（`file_content BYTEA`，不出现在 API 响应）；FAILED 文档一键重试、READY 文档可重建索引（清空旧分块重新解析/切片/向量化） |
| M7 | KB 页分块预览入口 | READY 文档行新增"眼睛"分块预览按钮（保留整行点击），直接触达侧滑预览 |
| M8 | 知识库/文档重命名 | KB 卡片与文档行均支持行内重命名（重名 409 校验）；后端 PATCH 接口 |
| M9 | 对话管理增强 | 侧边栏对话搜索（>3 条时显示）；对话置顶/取消置顶（后端 pinned 字段，置顶优先排序）；清空全部（强制输入"清空"确认）；聊天页多轮上下文开关（carryHistory 透传后端） |
| M10 | 检索评估沉淀 | 新表 `rag_eval`：检索调试页"保存评估"按钮持久化标注+Precision@K+MRR；历史记录列表；JSON/CSV 导出（CSV 带 BOM 兼容 Excel 中文） |
| M11 | MCP 工具进阶配置 | 自定义请求头（Key: Value 多行编辑，支持 Authorization 等鉴权）、超时时间（1–60s）按工具配置；每工具"试运行/健康检查"按钮；注册仅允许 GET/POST |
| M12 | 开放 API 能力 | 新表 `api_key` + `/api/keys` 管理（创建仅返回一次明文、前缀展示、吊销）；`X-API-Key` 认证过滤器（SHA-256 哈希校验、自动记录最近使用），等效对应租户身份调用全部开放接口 |
| M13 | 主题跟随系统 | themeMode=system + matchMedia 监听（见 B6） |
| M14 | 帮助/文档入口 | 新页面 `/help`：快速上手 5 步、6 条常见问题（折叠面板）、反馈渠道（仓库 Issues/邮箱） |

## 五、缺失内容（10/10 已处理）

| # | 内容 | 处理 |
|---|------|------|
| C1 | 上传大小上限说明 | 上传区明确"单文件 ≤ 10MB"，前端前置校验超限文件并跳过提示 |
| C2 | 登录限流规则说明 | 登录页注明"连续失败 5 次锁定 15 分钟，结束后自动解锁，忘记密码可由管理员重置"（与后端 LoginAttemptService 一致） |
| C3 | 密码强度 | 注册要求 ≥6 位且同时包含字母+数字（前后端一致校验）+ 实时强度条（弱/中/强）+ 确认密码字段；修改密码同强度要求 |
| C4 | Token 过期处理路径 | 401 统一派发事件 → 清凭证 + Toast"登录已过期，请重新登录" + 跳转登录页 |
| C5 | 冷启动期间停止按钮 | 停止按钮保留可用（可随时中断请求），title 明确说明"中断本次请求，已输出内容保留" |
| C6 | changelog 按用户存储 | 已读标记改为 `nexusrag_changelog_seen_{username}`，换账号登录可见新公告 |
| C7 | TopK 口径不一致 | 聊天页 TopK 扩展为 1/2/4/6/8/10/12/15/20（后端 clamp 同步 1–20），tooltip 说明含义与阈值过滤行为，与调试页口径统一 |
| C8 | 工具错误原文未本地化 | McpToolRegistry 失败信息全面中文映射（401/403/404/429/超时/连接失败/JSON 格式等），不再暴露英文堆栈 |
| C9 | 空知识库提问引导 | 聊天页检测所选 KB 文档数为 0 时显示专属引导横幅（指引上传/切换知识库） |
| C10 | 移动端 375px | 沿用既有 616px 验证通过的抽屉布局与 48px 触摸目标，新增页面（settings/admin/help）遵循同一规范；375px 实机验证留待用户真机确认（内置浏览器无小屏视口） |

## 六、线上验证结果（探针实测，2026-12-08）

| 检查项 | 预期 | 实测结果 |
|--------|------|----------|
| 前端 /chat/（Render 静态站） | 200 | ✅ 200 |
| /api/health | 200 | ✅ ok |
| 弱密码注册（纯数字 123） | 400 拒绝 | ✅ 400 |
| 探针账号登录 | 200 | ✅ |
| GET /api/auth/me | 返回角色 | ✅ role=user |
| GET /api/mcp/tools | 仅本租户工具（租户隔离） | ✅ 返回 0 条（旧 tenant-0 预置工具不再可见） |
| 探针用户访问 /api/admin/users | 403 | ✅ 403 |
| 聊天流（kbId=16） | citations/token/done 三事件齐全 | ✅ 全部存在，P0-1 主链路无回归 |
| POST /api/evaluations（JSONB 写入） | 200 | ✅ id=1，列表 count=1 |
| PATCH /api/conversations/{id}/pin | 置顶生效 | ✅ pinned=true（已恢复） |
| POST /api/keys 创建 + X-API-Key 调用 /api/kb + 吊销 | 全链路可用 | ✅ nxr_ 密钥鉴权调用成功后吊销 |
| GET /api/kb | 返回分块配置与文档数 | ✅ chunkSize=500 / chunkOverlap=80 / documentCount=1 |
| admin/admin123 登录 | 200 | ⚠️ 401 —— 生产库管理员密码与 schema 默认值不一致（与 v1.2.0 公告"管理员凭据单独发放"一致），请用你持有的管理员凭据登录验证 /admin 页面；非管理员 403 守卫已验证有效 |

> admin 密码说明：schema.sql 的默认密码语句带条件更新（仅当旧哈希匹配时才重置），生产库中管理员密码为当初单独发放的值，未被覆盖。如需重置为已知值，可在 Render Shell 中执行 UPDATE 或联系持有人。

## 七、回归影响与已知边界

- **旧会话兼容**：存量 localStorage token 用户继续走 Authorization 头，登录态无缝；重新登录后自动升级为 Cookie 模式。
- **探针/脚本兼容**：Authorization 头通道完整保留，所有原有 curl 探针姿势不变。
- **构建验证**：`mvn test` 10 个测试类全部通过；前端 13 个路由普通构建与静态导出双模式通过。
- **留待真机验证**：375px 小屏（报告 C10）、Safari 实机 Cookie 通道（回退逻辑已内置）。
