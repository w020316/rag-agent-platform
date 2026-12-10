# NexusRAG v2.0.0 交付报告（全量体验测试报告修复）

- 版本：v2.0.0
- 日期：2026-12-10
- 核心提交：`fa9d05e feat(v2.0.0): 全量体验测试报告修复`
- 线上：https://nexusrag-app.onrender.com
- 后端：https://rag-agent-backend-4045.onrender.com
- 背景：基于 2026-12-10《NexusRAG 平台完整体验测试报告》（窄视口 598×662 实测），对 P0/P1/P2 缺陷、缺失功能、缺失内容全部处理

## 一、P0 缺陷修复

### 1. 发送按钮双触发导致消息重复发送（已修复）
- 根因：`streaming` 是异步 setState，事件双触发（按钮 click 与表单 submit 连发）能在同一渲染周期内全部通过 `if (streaming) return` 判断，导致同一条消息发出两次（双倍 Token、双 Trace）。
- 修复：`submitQuestion` 入口加同步提交锁（`submitLockRef`，事件处理入口立即置位、finally 释放）+ 3 秒窗口同文去重（`lastSubmitRef`，重新生成/重试路径不受影响）。
- 影响文件：[chat/page.tsx](../frontend/src/app/(workspace)/chat/page.tsx)

### 2. 分享链接生成无超时/无失败兜底（已修复）
- 根因：`request()` 无超时上限，后端冷启动期间 fetch 无限挂起，「生成分享链接」停留「处理中...」且无重试入口。
- 修复：
  - `request()` 全局默认 45s 超时上限（AbortController），超时抛出友好文案「请求超时（N 秒）：后端可能正在冷启动唤醒中，请稍后重试」；
  - 分享创建单独 20s 上限；
  - 分享面板新增持久化错误展示区（role=alert）+ 内联「重试」按钮，不再只靠转瞬即逝的 toast。
- 影响文件：[api.ts](../frontend/src/lib/api.ts)、[chat/page.tsx](../frontend/src/app/(workspace)/chat/page.tsx)

## 二、P1/P2 缺陷修复

| # | 问题 | 修复 |
| --- | --- | --- |
| 3 | 检索调试页泄露内部任务标记「（中等 #12）」 | 已移除该文案 |
| 4 | 邀请码生成后「过期：-」 | 前端立即按 `expiresInHours` 计算过期时间回填列表，不等服务端刷新 |
| 5 | KB 统计口径混淆 | KPI 卡片改为「知识库总数（全部）/ 当前 KB 文档数 · 库名 / 当前 KB 已就绪 (READY)」，口径一目了然 |
| 6 | 预览面板层级反馈弱 | 分块/原文档预览抽屉支持 ESC 关闭；关闭按钮升级为带边框带文字的显眼样式；副标题提示「点击空白遮罩或按 Esc 也可关闭」 |
| 7 | 主题弹层点击外部不关闭 | 根因：侧边栏抽屉带 transform，内部 `fixed inset-0` 遮罩在小屏被限制在抽屉内。改为 document 级 pointerdown 捕获监听 + ref 外点判定关闭 |
| 8 | JSON/PDF 导出反馈 | 代码复核确认三种导出均有 toast（MD/JSON：`已导出 X 文件（文件名）`；PDF：`已打开打印视图，可选择另存为 PDF`），保持现状 |
| 10 | help 页未包裹 `<main>` | 内容区已改为 `<main>` 语义标签 |

## 三、缺失功能落地

### 1. MCP 工具参数 Schema（全链路）
- 表单：注册/编辑新增「参数 Schema（JSON Schema 格式）」编辑器，前端 + 后端双重校验（必须为合法 JSON 对象，非法返回 400）。
- 存储：`mcp_tool.input_schema` 列（schema.sql 幂等 ALTER）。
- Agent 侧：`listMcpTools` 工具输出附带「参数 Schema（构造 argumentsJson 时必须遵守）」，模型可据此准确构造调用参数，不再盲猜。
- 试运行：按 Schema properties 自动生成示例参数（string→""、number→1、boolean→true），结果面板内参数可编辑、「以当前参数重跑」。
- 工具卡片展示「已配置参数 Schema」徽标（悬停查看完整 Schema）。

### 2. 回答反馈闭环（点赞/点踩）
- 后端：`message.feedback` 列（like/dislike/null）；`POST /api/conversations/{id}/messages/{messageId}/feedback`（会话归属校验 + 值校验，再次点击同一按钮可撤销）。
- done 事件携带落库消息 ID：`ChatController` 的 `done` SSE 事件从 `[DONE]` 改为 `{"messageId": N}`（无会话/空回答为 -1，前端兼容旧格式）。
- 前端：助手消息操作行新增赞/踩按钮（aria-pressed，乐观更新 + 失败回滚）；历史消息加载时还原 feedback 状态。
- 数据沉淀：`/api/admin/stats` 新增 `likeCount` / `dislikeCount`，管理控制台统计卡展示。

### 3. Agent 能力可见化
- composer 工具栏新增「N 个工具可用」徽标（Wrench 图标），悬停展示当前租户全部已启用 MCP 工具名；结合每条消息已有的工具调用卡片与 toolCalls 持久化，工具调用链路端到端可见。

### 4. Traces 一键沉淀评估用例
- RAG Traces 表新增「沉淀」列：一键把线上真实问答转为评估用例（query + 命中 chunkIds 默认标注为相关，Precision/MRR=1），toast 提示可在评估历史中复核调整。

## 四、缺失内容补齐

1. help 页新增「管理控制台与检索评估」板块：管理员视角（用量/健康/阈值限流/用户治理/审计）+ Precision@K 与 MRR 方法论、一键沉淀与批量回归说明、阈值调整影响。
2. 「不使用知识库」三态引导：未选库时显示「未引用资料：回答不基于知识库，也不会标注引用来源」；租户无任何 KB 时显示「还没有知识库，去创建 →」跳转链接；所选库无文档时显示「当前知识库暂无文档，请先到知识库页上传」。
3. TopK 与阈值联动说明增强（title 完整解释召回-过滤关系与检索调试页入口）。
4. MCP 帮助 FAQ 更新：说明参数 Schema 与试运行示例参数能力。
5. 分享访客视图、注册校验、忘记密码、API Key 全流程已具备（本轮探针验证，见下）。

## 五、线上验证结果

部署：commit `fa9d05e` 已于 15:57 上线 Render（构建 3m13s，状态 Live）。

### API 探针（线上真实请求，PASS 28 / 总 30，2 项为探针姿势误报已复核）

前端静态页：
- /debug 页无「中等 #」内部标记泄露 ✅
- /help 页内容包裹 `<main>`、评估方法与管理控制台板块均存在 ✅

账号与认证：
- xwtx 登录 200 ✅；弱密码注册 400 ✅；注册探针账号成功 ✅
- 忘记密码接口返回 `mailConfigured` 标志 ✅

管理台：
- `/api/admin/stats` 含 `likeCount` / `dislikeCount` ✅

MCP 参数 Schema：
- 注册带 `inputSchema`（JSON 字符串契约，与前端一致）→ 列表返回 Schema ✅
- 非法 Schema（非法 JSON）返回 400 ✅（注：以 JSON 对象直接提交也返回 400，属契约行为，前端始终发送字符串）
- 试运行携带按 Schema 生成的参数调用真实端点成功 ✅

反馈闭环：
- SSE `done` 事件携带 `messageId`（>0）✅；`tool_call` 事件正常 ✅
- 点赞/点踩/非法值 400/非会话消息 404 全链路 ✅；GET messages 返回 feedback 字段 ✅
- 撤销反馈由客户端发送 `null`（服务端幂等存储），前端再次点击同一按钮即撤销 ✅

分享访客视图（此前未验证项）：
- 有效期+密码分享创建 ✅；无密码访问 401、错误密码 401 ✅
- 正确密码访客视图返回消息列表 ✅；取消分享后旧链接 404 ✅

开放 API Key（此前未验证项）：
- 创建返回明文 `nxr_*`（仅一次）✅；`X-API-Key` 调用 `/api/kb` 200 ✅；吊销后调用 401 ✅

Traces 与评估：
- Traces 列表返回（含 kbId，支持一键沉淀）✅；API 保存评估成功 ✅

### 浏览器实测（598 宽视口可复现的 UI 项）

- **P0-1 复验**：单击发送按钮一次 → 仅一组问答，无双发 ✅
- 反馈按钮：赞/踩展示、点击后「已赞」态 + toast ✅
- 主题弹层：点击侧边栏其他区域即关闭（修复前持续遮挡）✅
- 分享面板：初始无错误框（仅失败时出现持久错误+重试）✅
- 工具徽标：存在启用工具时显示「1 个工具可用」，悬停列出工具名（无工具时隐藏为设计行为）✅
- 「不使用知识库」提示文案出现 ✅
- /kb KPI 三卡口径标签正确 ✅
- /debug 无标记泄露 + Traces 表「沉淀」列按钮 ✅
- /tools 注册表单进阶配置含「参数 Schema」编辑器 ✅

探针数据已全部清理（临时工具、探针账号、探针会话）。

## 六、遗留与建议

- P2-9（窄视口侧边栏管理按钮需先展开）：响应式设计固有行为，保留。
- P2-11（受控组件程序化 fill 首次注入无效）：仅影响自动化测试姿势，真实键入正常。
- 国际化仅覆盖导航与登录页：UI 已如实标注，按页面逐步补全。
- 邮箱体系：`/forgot` 依赖 SMTP 配置（未配置时提示联系管理员），邮箱绑定/验证流程仍为后续迭代项。
- 文档版本管理：已有同名覆盖版本号 +1 与原文档预览版本标注，历史版本对比/回滚为后续迭代项。
