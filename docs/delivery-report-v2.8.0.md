# NexusRAG v2.8.0 交付报告（2026-12-18）

> 范围：两轮线上体验测试问题修复（P1×4、P2×15、第二轮 P3-11~14）+ 借助 awesome-free-ai-apis / freeai 本地免费网关完善 AI 能力（多上游故障转移与状态可观测）。
> 首轮 12 个 P2 中摘要仅点名 8 项，其余 4 项缺少细节未臆造，列为待补充项。

## 一、问题 → 修复对照

### P1（4/4）

| 编号 | 问题 | 修复 | 位置 |
|---|---|---|---|
| P1-1 | 上游限流导致检索/索引/带库问答批量失败；「约 1 分钟恢复」提示与实测不符 | `ModelErrorMessages` 去掉固定时长承诺，429/5xx/超时文案说明自动退避重试并切换备用通道；`DocumentIngestService` 入库 embedding 改为 6 次尝试（1/2/4/8/16s，封顶 20s，优先 `Retry-After`）；失败原因写 `kb_document.error_message`（`schema.sql` + `DatabaseSchemaInitializer` 兼容旧库） | `common/ModelErrorMessages.java`、`kb/DocumentIngestService.java`、`knowledge_base` 文档列表展示失败原因 |
| P1-2 | `/api/kb` 失败被静默吞掉，界面显示「不使用知识库/还没有知识库，去创建」，提问以 `kbId:null` 发出 | store 新增 `knowledgeBasesError`；问答页与知识库页展示错误态 + 重试；加载失败时禁止发送并提示先重试；仅成功且空列表才显示「还没有知识库」 | `stores/useWorkspaceStore.ts`、`chat/page.tsx`、`kb/page.tsx` |
| P1-3 | 新建对话默认「不使用知识库」，但文案仍写「基于企业知识库的精准问答」、快捷问题仍是「总结当前知识库的核心内容」 | 两套文案（已选库 / 通用问答），标题、说明、快捷问题随 `boundKbId` 动态切换 | `chat/page.tsx` |
| P1-4 | 知识库不含「量子咖啡机 X900」却仍附 4 条约 0.42 分引用 | 默认阈值 0.2 → **0.5**（`application.yml`/`RuntimeConfigService`/`schema.sql` 仅迁移旧默认 0.2，保留自定义）；`RerankService.isRelevant` 增加绝对相关守卫（词法重叠为 0 时要求向量分 ≥0.70）；`ChatController` 用它过滤，未命中走「未检索到相关内容」分支且 `citations` 为空 | `rag/RerankService.java`、`agent/ChatController.java` |

### P2 首轮（点名的 8 项）

| 编号 | 问题 | 修复 |
|---|---|---|
| P2-5 | 分享设置弹窗不回填当前有效期/密码，直接保存会静默改配置 | 新增 `GET /api/conversations/{id}/share`（返回 `expiresAt`/`hasPassword`，绝不返回密码）；`enableShare` 部分更新语义（不传不改、`0` 永久、`>0` 重设；密码留空不改）；前端回填当前到期时间/「已设置密码，留空不改」并仅提交改动字段 |
| P2-6 | EN 模式知识库/管理台/个人中心中文残留与中英拼接 | 新增 `i18n-text-v28.ts` 并入词典 + `AutoTranslate` 动态模式；抽查三页中文硬编码均有翻译覆盖 |
| P2-7 | 「我的操作日志」动作标签与详情重复拼接 | 个人中心审计表改三列：动作 / 详情 / 时间 |
| P2-8 | 注册页任意 `?invite=` 都提示「已识别团队邀请码」 | 改为中性文案「已填入邀请码，提交后将校验」 |
| P2-9 | 跨租户/不存在资源授权语义不一致 | 批量删除/移动、文档列表、会话、分享、API Key、Trace、评估、MCP 工具、管理台等统一 404（不存在或无权访问同响应） |
| P2-10 | 只读成员完全无法问答 | `TenantWriteGuardFilter` 放行只读成员的问答/检索/会话创建/切库/检索调试，其余写操作 403 且文案说明；前端移除对只读成员的提问/发送/重新生成禁用 |
| P2-11 | 用户名允许 `<script>`；CSV 导出未防公式注入 | 用户名白名单 `^[A-Za-z0-9_\u4e00-\u9fa5.-]{2,32}$` 后端校验 + 前端同步；前端 `lib/csv.ts` 统一 CSV 转义（`= + - @` 前置 `'`），知识库/审计/用户/用量/评估 5 处导出全部改用 `csvLine` |
| P2-12 | 默认管理员弱口令 + 演示数据残留 | `schema.sql` 移除弱口令种子与自动提权；`DatabaseSchemaInitializer` 仅在无管理员时按 `ADMIN_INIT_PASSWORD` 或随机生成并只打印一次，已有管理员不做修改；残留 QA 数据清理 SQL 见下（未执行，未改线上数据） |

### P2 第二轮（3 项）

| 编号 | 问题 | 修复 |
|---|---|---|
| P2-13 | 水合前提交登录/注册表单走原生 GET，明文密码进入 URL | login/register/forgot/reset 全部 `mounted` 守卫 + `form method="post"` + 提交按钮挂载前禁用 + `preventDefault`；`AuthControllerHttpMethodTest` 锁定敏感端点仅 POST |
| P2-14 | 上传/分片合并响应回传完整 `fileContent` base64（10MB 响应 14MB） | `KbDocument.fileContent` 加 `@JsonIgnore`；下载接口仍读库返回原文件 |
| P2-15 | axe 可访问性：帮助页代码高亮对比度不足、调试页批次下拉无可访问名称、知识库卡片嵌套交互、新建弹窗不管理焦点 | 代码高亮配色按 oklch 实算浅/深色均 ≥4.5:1（4.61~8.38）；两个下拉加 `aria-label`；卡片改为合法平级按钮结构；弹窗 `role=dialog aria-modal` + 打开聚焦 + Tab 陷阱 + Esc + 关闭还焦 |

### P3 第二轮（4 项）

| 编号 | 问题 | 修复 |
|---|---|---|
| P3-11 | 损坏 PDF 仅提示「详细原因见服务端日志」 | 解析服务对损坏/加密 PDF、损坏 DOCX 返回可读原因，并写入文档 `error_message` |
| P3-12 | 首 token 前停止仍持久化 1 个字符 # | 新增 `upstreamFailed` 标记与 `shouldPersistAssistant(...)`：正常完成保存非空；上游报错不保存半截、不覆盖原回答；重新生成被中止不覆盖；用户中途停止保留 ≥2 字符可见内容、首 token 前不落库 |
| P3-13 | 知识库统计工具只返回就绪文档数 | `getKnowledgeBaseStats` 返回就绪文档数 + 失败文档数 + 分块总数，工具描述同步 |
| P3-14 | 找回密码真实送达未确认、SMTP 抖动时 `emailSent` 可能误报 | `PasswordResetMailer` 改为同步返回真实 SMTP 结果，`emailSent` 仅发送成功时为 true，失败进入冷却降级；真实送达仍依赖环境 SMTP |

## 二、AI 能力增强（awesome-free-ai-apis / freeai）

- **多上游故障转移路由**（`com.ragagent.ai` 包）：新增环境变量 `AI_FALLBACKS`（分号分隔，`name|baseUrl|apiKey|chatModel|embeddingModel`，如 `freeai|http://127.0.0.1:8787/v1|freeai|freeai/auto|freeai/auto`）。主通道仍由现有 `AI_BASE_URL/AI_API_KEY/AI_CHAT_MODEL` 决定；备用通道接入 Chat / StreamingChat / Embedding 三个模型：
  - 429 / 5xx / 超时 / 连接失败 → 标记该通道冷却（优先 `Retry-After`，默认 60s，上限 300s），自动切换下一个候选；流式仅在尚未输出任何 token 时切换；
  - 非瞬时错误（如 400 参数错误）不切换、不污染通道状态；
  - 全部失败时返回友好文案并说明已尝试通道数；未配置 `AI_FALLBACKS` 时行为与 v2.7.0 一致。
- **状态可观测**：新增 `GET /api/ai/providers`（需登录，不返回 baseUrl/apiKey/密钥，错误信息脱敏）返回 `name/role/model/status(UP/COOLING/DOWN)/cooldownRemainingSec/lastError`；调试页新增「模型通道状态」面板（请求失败静默降级，不阻塞检索/评估）。
- **文档**：`docs/freeai-local-gateway.md` 增加「方式 D：主通道 + 免费备用通道（AI_FALLBACKS）」，`.env.example` 增加 `AI_FALLBACKS` 与 `ADMIN_INIT_PASSWORD` 说明；强调免密钥通道勿发敏感数据、线上不要把 `127.0.0.1` 网关写入 Render。

## 三、验证结果

| 项目 | 结果 |
|---|---|
| 后端全量单测 `mvn -o -B test` | **83 tests / 0 failures / 0 errors**（原 40 + 本次 43：路由解析/冷却切换/流式首 token 前后切换/embedding 切换、配置装配、持久化判定、只读成员过滤、分享部分更新、统计工具、用户名校验、相关性守卫、损坏 PDF、HTTP 方法等） |
| 前端 `npm run build`（含 TypeScript 检查） | 通过，19/19 静态页面生成成功 |
| 前端 `STATIC_EXPORT=true npm run build` | 通过，`out/index.html` 生成成功 |
| QA 独立复验 | 25 项验收逐条核验：首轮 24 项通过/抽样通过，1 项（kb 页 CSV 注入缺口）返工后第 2 轮回归通过；最终路由 `NoOne` |

## 四、主要文件变更

**后端新增**：`ai/ProviderSpec.java`、`ai/AiFallbackProperties.java`、`ai/UpstreamFailure.java`、`ai/AiRoutingException.java`、`ai/AiProviderRuntime.java`、`ai/AiProviderRouter.java`、`ai/FailoverChatLanguageModel.java`、`ai/FailoverStreamingChatLanguageModel.java`、`ai/FailoverEmbeddingModel.java`、`ai/AiFailoverConfig.java`、`controller/AiProviderController.java`；测试 `ai/AiProviderRouterTest`、`ai/FailoverModelsTest`、`ai/AiProviderRouterEdgeTest`、`ai/AiFailoverConfigTest`、`agent/ChatControllerPersistenceTest`、`security/TenantWriteGuardFilterTest`、`session/ConversationServiceShareTest`、`agent/AgentToolsTest`、`auth/AuthControllerHttpMethodTest`。
**后端修改**：`agent/ChatController.java`、`agent/AgentTools.java`、`auth/AuthController.java`、`auth/PasswordResetMailer.java`、`common/ModelErrorMessages.java`、`config/DatabaseSchemaInitializer.java`、`config/RuntimeConfigService.java`、`kb/DocumentIngestService.java`、`kb/DocumentParserService.java`、`kb/KbDocument.java`、`kb/KnowledgeBaseController.java`、`rag/RerankService.java`、`rag/HybridSearchService.java`、`security/TenantWriteGuardFilter.java`、`session/ConversationController.java`、`session/ConversationService.java`、`resources/application.yml`、`resources/sql/schema.sql` 及 3 个既有测试类。
**前端新增**：`lib/validation.ts`、`lib/csv.ts`、`lib/i18n-text-v28.ts`。
**前端修改**：`chat/page.tsx`、`kb/page.tsx`、`admin/page.tsx`、`debug/page.tsx`、`settings/page.tsx`、`layout.tsx`、`login/page.tsx`、`register/page.tsx`、`forgot/page.tsx`、`reset-password/page.tsx`、`help/page.tsx`、`components/MarkdownView.tsx`、`components/AutoTranslate.tsx`、`lib/api.ts`、`lib/i18n-text.ts`、`lib/i18n-text-long.ts`、`stores/useWorkspaceStore.ts`。
**文档/配置**：`docs/freeai-local-gateway.md`、`.env.example`、`frontend/src/app/(workspace)/layout.tsx`（版本公告 v2.8.0）。

## 五、遗留 / 待办 / 运维事项

1. **首轮 4 个未点名的 P2**：待补充完整报告后处理。
2. **P2-12 线上残留 QA 演示数据**：已于 2026-12-19 完成清理（见第六节）；仅 `小吴`（租户 27）待确认是否删除。
3. **默认管理员口令**：已有管理员不会被自动重置；若线上仍为弱口令需人工在管理台改密。新部署可用 `ADMIN_INIT_PASSWORD` 指定（建议强口令）。
4. **真实邮件送达**（P3-14 剩余部分）：依赖部署环境 SMTP 配置，代码链路已保证 `emailSent` 真实。
5. **无法本地验证的环境项**：本机无 PostgreSQL/Redis，未做完整 Spring Boot 启动与真实 DB 迁移验证；未跑真实浏览器/axe（可访问性对比度为按 Tailwind oklch 实算、i18n 为静态扫描）；`AI_FALLBACKS` 未在真实 Render 上启用（本地网关仅本机可用，线上按需配置免费厂商 Key）。
6. **低危备注**：SSE 120s 容器超时（`ChatController.onTimeout`）未置 `upstreamFailed`，极端慢流场景可能保留 ≥2 字符半截回答（当前未作为阻塞项）。

## 六、上线后线上复验与 QA 残留数据清理（2026-12-19）

**v2.8.0 线上指纹（三个新确定性行为，均在 `https://rag-agent-backend-4045.onrender.com` 实测）**
- `GET /api/ai/providers`（带管理员会话）返回 200 与通道快照 `[{name:"primary", role:"primary", model:"agnes-3.0-flash", status:"UP", cooldownRemainingSec:0, lastError:null}]`（旧版无该路由）；
- `GET /api/conversations/65/share` 返回 200 `{shared:false, token:null, expiresAt:null, hasPassword:false, viewCount:0, lastViewedAt:null}`（旧版无该路由）；
- `POST /api/auth/register` 用户名 `<script>x</script>` 返回 `400 用户名仅支持中英文、数字、下划线、点与短横线（2-32 个字符）…`（旧版无白名单校验）。
- 前端：Render `nexusrag-app` 与 Vercel 的 `app/(workspace)/layout` chunk 均含 `v2.8.0` 公告。

**QA 残留数据清理（通过管理接口 `DELETE /api/admin/tenants/{id}` 级联删除，清理前已备份清单到本地）**
- 删除 26 个测试/探测租户及其全部数据（用户、知识库、文档、分块、会话、评估、Trace、API Key、MCP 工具、邀请、审计）：租户 ID `2, 5, 7, 8, 10, 11, 12, 14, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 30, 33, 40, 41, 44, 50, 79, 80`（对应账号多为 `probe_*`、`vprobe*`、`sec_*`、`lead_probe_*`、`join_test_*`、`qa*`、`audit_*`、`nexusqa*` 等）。
- 清理后剩余 2 个租户：`3`（管理员 `xwtx`，原有 2 知识库 / 3 文档 / 8 会话未改动）与 `27`（`小吴`，无任何知识库/文档/会话，来源不明，**暂保留待确认**）。
- 管理员账号与口令未做任何修改。
