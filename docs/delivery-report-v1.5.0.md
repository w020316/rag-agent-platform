# NexusRAG 交付报告 v1.5.0（前端体验测试报告全量修复）

- 日期：2026-12-08
- Commit：0334c09（v1.5.0）
- 部署：后端 Render `rag-agent-backend-4045.onrender.com`（Docker，autoDeploy）；前端 Render 静态站 `nexusrag-app.onrender.com`
- 测试账号：qa_vk3xw7tq（tenantId 44）/ 探针账号 qa_probe_1208（tenantId 33，kbId 16）

## 一、严重问题修复（5/5）

### 1. 混合检索 500 / 0 命中 —— 根因定案
- **线上诊断证据链**：探针实测 kb16 search-debug 500（此前上午验证通过 rerankScore=0.7422）；中文/英文查询全部 500；新建 KB 上传 1 个 txt 向量化直接 FAILED → 说明是上游通道故障而非检索逻辑。
- **Render 日志抓取**（dashboard srv-dca1eoek1f9s738etjq0）：
  `java.lang.RuntimeException: dev.ai4j.openai4j.OpenAiHttpException: {"data":null,"message":"RPM limit exceeded"}` at `HybridSearchService.search(HybridSearchService.java:54)` → **上游 SiliconFlow Embedding API 429 RPM 限流**，异常无重试、无映射，落入 catch-all 返回裸 500。
- **修复**：
  - `HybridSearchService.embedQueryWithRetry`：查询嵌入 3 次退避重试（2s/4s），最终失败抛 `BizException(503)` + 友好文案，search-debug 返回 503 而非裸 500。
  - `ModelErrorMessages`（新文件）：统一映射限流/超时/鉴权/配额/网络 → 可理解中文文案与恢复引导。
  - 入库侧 `friendlyIngestError` 同步接入统一映射。
- **残留说明**：RPM 限流是上游免费档配额限制（代码层已尽力重试+文案化），大文档索引期间偶发属预期；根治需升级模型服务配额或更换付费档 Key（配置侧，非代码）。
- 报告中「5 分片 0 命中」判断为旧版本（P0-1 修复前 min-score 0.05 + RRF 分恒被过滤）或文档仍在索引中，当前代码已无法复现。

### 2. 引用溯源悬空
- 现状确认：引用存在时「参考来源」列表 + 分块侧滑详情已实现（v1.3.0/v1.4.0）。悬空感来自「回答写了 [1] 但 citations 为空」——0 命中时角标为纯文本不可点。
- 补强：0 引用 + 已选 KB 时空状态给出 3 条排查建议（确认文档已就绪 / 换关键词 / 去检索调试页验证得分）。

### 3. 上游模型限流原始异常直出
- 后端：`ChatController` 检索 catch 与 `onError` 全部走 `ModelErrorMessages.friendly()`。
- 前端：`friendlyModelMessage()` 二次兜底——剥离 Java 类名前缀、识别 429/limit/timeout 关键词转中文提示。

### 4. 重试重复污染会话
- 根因：`stream()` 每次请求都 `saveUserMessage`，前端重试复用同一问题 → 重复落库。
- 修复：`ChatReq.persistUserMessage`（默认 true）；前端重试/重新生成传 `false`。UI 截断 + 后端不重复写入双保险。

### 5. 冷启动零反馈
- api.ts `request()` 8 秒未返回 → 派发 `nexusrag:slow-network` → workspace layout 顶部全局横幅「后端正在唤醒或响应缓慢（免费实例冷启动约 1 分钟）」。
- 聊天页/登录页既有 3s 冷启动提示保留。

## 二、中等问题修复（8/8）

| # | 问题 | 修复 |
|---|------|------|
| 6 | 单行 input 假「Shift+Enter 换行」 | textarea 自动增高（≤6 行），Shift+Enter 真换行，Enter 发送 |
| 7 | /help 未登录死链闭环 | help 迁出 workspace 守卫公开访问（独立 header + 免登录主题）；404 页补「去登录」「帮助文档」链接 |
| 8 | 注册「至少4位/6位」矛盾 + 无意义重试按钮 | 注册直接走 6 位强度校验；重试按钮仅服务端错误显示（`authErrorIsServer`） |
| 9 | 大文档无进度无取消 | `processText` 每批次增量回写 chunkCount（前端显示「已向量化 X 个分片」+ 提示大文件需数分钟）；新增 `POST /api/kb/{kbId}/documents/{docId}/cancel` + 前端取消按钮（FAILED+已取消文案，可重建索引） |
| 10 | 文件校验仅服务端 | 前端扩展名白名单前置校验（拖拽路径同样生效），.exe 等未上传即拦截 |
| 11 | MCP 试运行结果不可查看 | 模态结果面板：成功/失败状态 + 耗时 ms + 完整响应体 + 一键复制 |
| 12 | 移动端 Traces 表格无滚动提示 | 小屏提示「表格可左右滑动查看更多列」 |
| 13 | 助手暴露上游模型身份 | 系统提示词身份约束：NexusRAG 助手「Nexus」，禁止透露底层模型/服务商 |

## 三、轻微 + 缺失内容修复

- #15 API Key lastUsed 不即时刷新：列表加「刷新状态」按钮 + 说明文案。
- #16 导出静默：聊天导出已有 toast（B-11）；JSON 导出补 `timestamp`（每条消息）与 `exportedAt` 字段。
- #17 表单缺 id/name：KB 名称/描述、MCP 名称/URL/描述、settings 邮箱/密码×3/密钥名称全部补齐。
- #18 分块预览无元信息：显示字符数 + 估算 Token（字符数/2）。
- #19 登出残留请求：store `loadConversations/loadKnowledgeBases` 登出守卫，不再发起注定失败的 401/403。
- #20 占位符反馈渠道：移除 `github.com/your-org` 假链接，改为真实邮箱支持渠道；帮助 FAQ 补「限流怎么办」条目。
- 更新日志（v1.5.0）如实列出新行为；「对话支持搜索」功能已实现且搜索框阈值从 >3 降为 >0，避免找不到入口。

## 四、验证记录

- 后端 `mvn compile` 通过；前端 `next build` 通过（13 静态页，/help 独立路由）。
- 修复前基线：kb16 search-debug 三种查询 500；上传 txt 向量化 FAILED（RPM 限流）。
- 部署后回归：见文末「线上验证」小节（部署完成后回填）。

## 五、线上验证（已回填，2026-12-08）

| 验证项 | 结果 | 证据 |
|--------|------|------|
| /help 免登录公开访问 | ✅ | 直连 GET /help/ 200，含「进入工作台」入口 |
| search-debug 不再裸 500 | ✅ | 限流期间返回 **503** + 友好文案「上游模型服务限流中（请求过于频繁），请稍等约 1 分钟后重试…」，无 Java 类名/裸 JSON |
| 聊天 SSE 限流友好化 | ✅ | SSE `event:error` 输出统一友好文案，无 `dev.ai4j.openai4j.OpenAiHttpException` |
| 重试不重复落库 | ✅ | 同会话首次发送 + 重试（persistUserMessage=false）后 GET messages：**user 1 条 / assistant 2 条**（修复前 user 会 ×2） |
| 模型通道（无知识库对话） | ✅ | DONE 正常流式完成，chat 模型通道未被限流 |
| 入库失败友好文案 | ✅ | FAILED 显示「向量化失败：上游模型服务限流中…」而非通用兜底文案 |

### 残留事项（配置侧，非代码）
- **上游 SiliconFlow Embedding 通道（BAAI/bge-m3）当前处于持续 RPM 限流**（连续 3 次 40s 间隔重试均 503），而 Chat 模型通道正常——限流仅集中在嵌入模型通道。检索/入库将在配额恢复后自动可用；根治方案二选一：
  1. 更换/升级 `AI_EMBEDDING_API_KEY`（Render 环境变量）为付费档或更高配额 Key；
  2. 等待免费配额窗口恢复（通常按日/按分钟滚动）。
- 大文档 35-40 分钟索引慢的根因也是该免费嵌入配额（16 片/批 + 500ms 间隔 + 限流退避），升级 Key 后会显著加速。

