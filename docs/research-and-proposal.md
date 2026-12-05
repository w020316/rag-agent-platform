# `rag-agent-platform` 竞品调研与架构演进立项方案

## 目录

1. [引言](#一引言)
   - 1.1 [立项背景与目标](#11-立项背景与目标)
   - 1.2 [当前项目现状审计](#12-当前项目现状审计)
2. [竞品调研与横向对比](#二竞品调研与横向对比)
   - 2.1 [竞品基础信息与技术栈对比](#21-竞品基础信息与技术栈对比)
   - 2.2 [竞品 SWOT 分析](#22-竞品-swot-分析)
   - 2.3 [量化评分表（1–5 分）](#23-量化评分表15-分)
   - 2.4 [对本项目的借鉴意义](#24-对本项目的借鉴意义)
3. [方案详情](#三方案详情)
   - 3.1 [模块划分与接口定义](#31-模块划分与接口定义)
   - 3.2 [系统与部署架构图](#32-系统与部署架构图)
   - 3.3 [技术栈选型理由说明](#33-技术栈选型理由说明)
   - 3.4 [核心功能实现思路](#34-核心功能实现思路)
4. [风险评估与应对策略](#四风险评估与应对策略)
5. [里程碑计划（按阶段）](#五里程碑计划按阶段)

---

## 一、引言

### 1.1 立项背景与目标

`rag-agent-platform` 当前已具备基于 Java 17 + Spring Boot 3.4 + LangChain4j + PostgreSQL (pgvector) 的基础 RAG 检索与 Agent 对话雏形，以及 Next.js 15 前端入口。但随着业务向多租户、复杂文档入库、高精度检索与可观测性演进，现有原型在**会话持久化、异步文档处理、精排与评估、前端工程化**等方面存在明显短板。

本次调研旨在通过横向对比 4 个高 Star（>30k）且近期活跃更新的开源 RAG/Agent 平台，明确本项目的差异化定位与演进路径，形成可落地的技术立项方案，供技术评审后启动编码实施。

### 1.2 当前项目现状审计

- **后端技术栈**：Java 17、Spring Boot 3.4.3（Web、Validation、Security、Data Redis）、LangChain4j 1.0.0-beta1（`langchain4j-spring-boot-starter`、`langchain4j-open-ai-spring-boot-starter`）、MyBatis-Plus 3.5.10.1、PostgreSQL（pgvector 混合检索）、JJWT 0.12.6、Apache PDFBox 3.0.3、Apache POI 5.3.0、Lombok。
- **前端技术栈**：Next.js 15.2.6（App Router、Turbopack）、React 19.0.4、TypeScript 5.7.3、Tailwind CSS 4.0.9、lucide-react 0.475.0。
- **已实现模块**：
  - `auth`：`SysUser`、`SysUserMapper`、`AuthController`
  - `security`：`JwtTokenProvider`、`JwtAuthFilter`、`RateLimitFilter`、`TenantContext`、`SecurityConfig`
  - `kb`：`KnowledgeBase`、`KbDocument`、`DocumentParserService`（PDF/DOCX/MD）、`DocumentIngestService`、`KnowledgeBaseController`
  - `rag`：`HybridSearchService`
  - `agent`：`ChatController`、`AgentTools`
  - `common/config/controller`：`ApiResponse`、`BizException`、`GlobalExceptionHandler`、`HealthController`、`RagAgentApplication`
  - `frontend`：`app/page.tsx`、`app/layout.tsx`、`app/globals.css`、`lib/api.ts`
- **核心短板（Gaps）**：
  1. **前端工程化薄弱**：仅单文件 `page.tsx` + `api.ts`，缺乏模块化组件树、状态管理与多页面路由。
  2. **缺少会话持久化**：后端无 `Conversation` / `Message` 持久化与历史消息管理模块。
  3. **RAG 管线缺少精排与评估**：无独立的 Reranking、检索评估（Evaluation）及可观测性/指标（Observability/Metrics）模块。
  4. **测试覆盖率低**：后端仅 3 个单元测试文件，前端无测试。
  5. **缺少异步入库队列**：大文档解析与向量化入库缺少异步任务队列与死信（DLQ）容错机制。

---

## 二、竞品调研与横向对比

本次选取 **Dify**、**RAGFlow**、**AnythingLLM**、**FastGPT** 四个开源项目（均满足 Star > 5k 且近 3 个月有活跃代码更新）。

### 2.1 竞品基础信息与技术栈对比

| 维度 | Dify (`langgenius/dify`) | RAGFlow (`infiniflow/ragflow`) | AnythingLLM (`Mintplex-Labs/anything-llm`) | FastGPT (`labring/FastGPT`) |
| :--- | :--- | :--- | :--- | :--- |
| **GitHub Stars** | 162,461 | 95,188 | 68.9k | 30,147 |
| **最近更新** | 2026-12-05 | 2026-12-05 | 2026-11-24 | 2026-12-05 |
| **开源协议** | Modified Apache 2.0（多租户 SaaS 及去 Logo 需商业授权） | Apache-2.0 | MIT | FastGPT Open Source License（禁止未授权提供 SaaS 服务） |
| **后端技术栈** | Python 3.13, Flask 3.1, Celery 5.6, SQLAlchemy, PostgreSQL, Redis, uv workspace | Go 1.27 (Gin, GORM, Eino, CGO + ONNX Runtime/pdfium), Python SDK | Node.js (>=18), Express, Prisma ORM (SQLite), llama.cpp | Node.js (22/24/26), TypeScript, Next.js 全栈, MongoDB |
| **前端技术栈** | Next.js, React, TypeScript, Tailwind, ReactFlow, Zustand, Jotai, TanStack Query | React, TypeScript | React, ViteJS | Next.js, React, Chakra UI, pnpm + Turborepo |
| **向量/存储引擎** | 30+ 可插拔向量库（`dify-vdb-*`） | Elasticsearch / 自研 Infinity, MySQL/openGauss, MinIO, NATS, Kvrocks | LanceDB（默认）+ 9+ 向量库 | PostgreSQL (pgvector) / Milvus / OceanBase, MongoDB |
| **核心能力** | 可视化工作流、Agent 编排、RAG、MCP、RBAC、可观测（OTel/Langfuse）、评估（Ragas/DeepEval） | DeepDoc 深度解析、模板化分块、知识编译（Wiki/Graph/Mind Map）、Agentic RAG、Eino + MCP | 本地优先、35+ LLM 路由、无代码 Agent Flows、MCP、定时任务、嵌入式 Widget | 可视化 Flow 工作流、双向 MCP、多格式 RAG 与 QA 拆分、单点检索测试、全链路日志 |
| **部署复杂度** | 中高（Docker Compose 多容器编排，含 API/Worker/Sandbox/Plugin Daemon 等） | 中高（至少 4C16G，依赖 ES/MySQL/MinIO/NATS/Kvrocks；源码编译需 CGO） | 低-中（桌面一键安装包 / 单容器 Docker / 云模板） | 中（Docker Compose 一键脚本，生产需维护 MongoDB + 向量库 + 对象存储） |

### 2.2 竞品 SWOT 分析

- **Dify**
  - **Strengths**：162k+ Star 社区生态，可视化工作流 + RAG + Agent + 30+ 向量库插件，内置 OpenTelemetry/Langfuse 可观测与 Ragas/DeepEval 评估。
  - **Weaknesses**：多容器部署栈重、资源占用高，代码库重构频繁。
  - **Opportunities**：企业级可视化 Agentic 工作流与 MCP 集成需求爆发。
  - **Threats**：Modified Apache 2.0 协议限制多租户 SaaS 商业化；LangGraph/n8n/Coze 竞争激烈。
- **RAGFlow**
  - **Strengths**：95k+ Star，DeepDoc 深度文档解析与模板化分块精度领先，Go 1.27 架构高性能，Apache-2.0 协议友好。
  - **Weaknesses**：跨 Go + CGO + Python + 多重中间件（ES/MySQL/MinIO/NATS/Kvrocks），二次开发与运维门槛高。
  - **Opportunities**：AI Agent 上下文基础设施与 MCP 生态集成。
  - **Threats**：大模型原生超长上下文对传统 RAG 的替代压力。
- **AnythingLLM**
  - **Strengths**：MIT 协议友好，本地优先开箱即用，支持 35+ LLM 与 9+ 向量库，部署极简。
  - **Weaknesses**：多用户权限、白标与嵌入式 Widget 仅限 Docker 版；Node 多进程在裸机运维有成本。
  - **Opportunities**：零数据泄露的本地/私有化 AI 工作区需求增长。
  - **Threats**：Open WebUI、Dify 等自托管工作区竞品挤压。
- **FastGPT**
  - **Strengths**：TypeScript Monorepo + DAL 抽象清晰，单点检索调试、QA 拆分与全链路追踪体验优秀。
  - **Weaknesses**：自定义开源协议限制未授权 SaaS；依赖 MongoDB + 向量库双库，运维复杂度上升。
  - **Opportunities**：企业私有云可视化 Agentic RAG 与插件生态扩展。
  - **Threats**：Dify、RAGFlow 等同类平台竞争与协议快速演进带来的维护成本。

### 2.3 量化评分表（1–5 分）

| 竞品 | 架构设计 (Architecture) | 社区生态 (Community) | 部署运维 (Deployment) | 可扩展性 (Extensibility) | 功能完整度 (Functionality) | 综合评分 (Overall) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **AnythingLLM** | 4.5 | 5.0 | 4.8 | 4.7 | 4.8 | **4.8** |
| **Dify** | 4.5 | 5.0 | 3.5 | 5.0 | 5.0 | **4.6** |
| **RAGFlow** | 4.5 | 5.0 | 3.0 | 4.5 | 5.0 | **4.5** |
| **FastGPT** | 4.5 | 4.7 | 3.8 | 4.4 | 4.7 | **4.4** |

### 2.4 对本项目的借鉴意义

1. **坚持轻量级企业架构**：保留当前 **Java 17 + Spring Boot 3 + PostgreSQL (pgvector) + Redis** 架构，避免引入 Elasticsearch、MongoDB、NATS 等过重中间件。
2. **吸收各家所长**：借鉴 **FastGPT** 的单点检索调试与全链路追踪、**Dify** 的可观测与评估体系、**RAGFlow** 的分块可解释性，以及 **AnythingLLM** 的轻量化部署体验。

---

## 三、方案详情

### 3.1 模块划分与接口定义

在现有 `auth`、`security`、`kb`、`rag`、`agent`、`common` 基础上，重构并补齐以下业务域：

1. **`session`（会话与消息域）**：负责 `Conversation` 与 `Message` 持久化、上下文窗口裁剪、SSE 流式断线处理与引用溯源（Citations）存储。
2. **`kb`（知识库与异步入库域）**：在 `DocumentParserService` / `DocumentIngestService` 基础上拆分异步任务调度（Redis Stream + 数据库状态机）与死信重试，支持分块预览与人工微调。
3. **`rag`（检索与精排域）**：保留 `HybridSearchService`（pgvector 向量 + 全文检索 RRF 融合），新增 `RerankService` 与单点检索调试接口。
4. **`agent`（编排与工具域）**：基于 LangChain4j 扩展多工具调用、MCP 客户端适配及知识库绑定策略。
5. **`observability`（可观测与评估域）**：记录每次检索与生成的 Trace（耗时、Token 消耗、召回分块 ID、Rerank 分数），提供基础 RAG 评估指标。
6. **`frontend`（模块化前端）**：拆分为 `app/(auth)`、`app/(workspace)/chat`、`app/(workspace)/kb`、`app/(workspace)/debug`、`components/ui`、`stores/`（Zustand）与 `lib/api/`。

**核心 API 边界（统一挂载于 `/api/v1`，沿用 `ApiResponse<T>` 与 `TenantContext` 租户隔离）**：
- **认证与租户**：`POST /api/v1/auth/login`、`POST /api/v1/auth/register`、`POST /api/v1/auth/refresh`
- **知识库与文档**：
  - `GET/POST /api/v1/kbs`（知识库 CRUD）
  - `POST /api/v1/kbs/{kbId}/documents`（上传并触发异步入库，返回 `taskId`）
  - `GET /api/v1/kbs/{kbId}/documents/{docId}/chunks`（分块预览与状态查询）
  - `POST /api/v1/kbs/{kbId}/search-debug`（单点混合检索 + 精排调试）
- **会话与对话**：
  - `GET/POST /api/v1/conversations`（会话列表与新建）
  - `GET /api/v1/conversations/{id}/messages`（历史消息与引用溯源）
  - `POST /api/v1/conversations/{id}/chat/stream`（SSE 流式对话，支持 Abort 停止）
- **可观测与健康检查**：`GET /api/v1/traces`、`GET /api/v1/health`

### 3.2 系统与部署架构图

```text
+-----------------------------------------------------------------------+
|                         Client (Browser / Web)                        |
+-----------------------------------+-----------------------------------+
                                    | HTTPS / SSE
                                    v
+-----------------------------------------------------------------------+
|                 Frontend Container (Next.js 15 Standalone)            |
|  app/(workspace)/chat | kb | debug  |  Zustand Stores  |  lib/api     |
+-----------------------------------+-----------------------------------+
                                    | REST / SSE (/api/v1/**)
                                    v
+-----------------------------------------------------------------------+
|                 Backend Container (Spring Boot 3.4 / Java 17)         |
|  Security (JWT + TenantContext + RateLimitFilter)                     |
|  +---------+  +------------+  +---------+  +-------+  +-------------+ |
|  |  auth   |  |  session   |  |   kb    |  |  rag  |  |    agent    | |
|  +---------+  +------------+  +----+----+  +---+---+  +------+------+ |
|                                    |           |             |        |
|                              Async Worker      |       LangChain4j    |
|                            (Redis Stream)      |      (LLM / Tools)   |
+------------------------------------+-----------+-------------+--------+
                                     |           |             |
                 +-------------------+           |             v
                 v                               v      +--------------+
+---------------------------------+  +----------------+ | External LLM |
|        Redis 7 Container        |  |  PostgreSQL 16 | | & Rerank API |
|  RateLimit / JWT / Ingest Queue |  |  + pgvector    | +--------------+
+---------------------------------+  | (Meta/History/ |
                                     |  Vector Index) |
                                     +----------------+
```

### 3.3 技术栈选型理由说明

- **保留 Java 17 + Spring Boot 3.4 + LangChain4j**：团队已有代码资产与企业级稳定性，Spring Security + JJWT + `RateLimitFilter` 已具备多租户安全雏形，无需为追随竞品而重写为 Python/Go。
- **坚持 PostgreSQL + pgvector 单库方案**：相比 FastGPT（MongoDB + 向量库）和 RAGFlow（ES + MySQL + MinIO + NATS），单库极大降低中小团队的运维复杂度与数据一致性成本。
- **前端升级为 Next.js 15 + Zustand + Tailwind CSS 4**：解决当前单文件 `page.tsx` 难以维护的问题，Zustand 轻量且适合管理流式对话状态与知识库选择。

### 3.4 核心功能实现思路

1. **异步文档入库与状态机**：上传文件后先落库 `KbDocument(status=PENDING)` 并写入 Redis Stream；后台 Worker 消费后依次执行 `PARSING -> CHUNKING -> EMBEDDING -> COMPLETED/FAILED`，失败超过最大重试次数进入死信队列并记录错误堆栈，前端通过轮询或 SSE 获取进度。
2. **混合检索 + 精排（Hybrid + Rerank）**：`HybridSearchService` 先执行 pgvector 余弦相似度与 PostgreSQL `tsvector` 全文检索，通过 RRF（Reciprocal Rank Fusion）合并 Top-K 候选；随后可选经过 `RerankService` 重排，截断后注入 Prompt 并附带 `chunk_id` 引用标记。
3. **流式对话与会话持久化**：`ChatController` 接收请求后先加载近期 N 轮历史消息，调用 LangChain4j `StreamingChatLanguageModel` 输出 SSE 事件（`token`、`citation`、`done`、`error`），在流结束或用户主动中断时将完整/部分回复持久化至 `Message` 表。

---

## 四、风险评估与应对策略

| 风险项 | 影响 | 应对策略 |
| :--- | :--- | :--- |
| **LangChain4j 1.0.0-beta1 API 变动** | 升级时可能出现破坏性变更 | 通过内部 `LlmGateway` / `EmbeddingGateway` 接口隔离 LangChain4j 具体实现，锁定依赖版本。 |
| **pgvector 大规模向量性能瓶颈** | 百万级分块下检索延迟上升 | 为 `embedding` 列建立 HNSW 索引，按 `tenant_id` / `kb_id` 预过滤，控制单库分块规模。 |
| **大文件解析 OOM** | PDFBox/POI 解析超大文件导致内存溢出 | 限制单文件大小与并发解析数，采用流式读取并在异步 Worker 中设置独立内存保护。 |
| **测试覆盖不足导致回归** | 重构与新增模块易引入 Bug | 引入 Testcontainers（PostgreSQL + Redis）编写核心链路集成测试，前端补充关键交互 E2E 测试。 |

---

## 五、里程碑计划（按阶段）

### 阶段一：核心闭环与工程化重构
- **交付内容**：
  - 后端：实现 `session` 会话持久化模块与 SSE 流式持久化；改造 `DocumentIngestService` 为 Redis 异步队列 + 状态机。
  - 前端：拆分 `page.tsx` 为多路由工作台（对话、知识库管理、登录），引入 Zustand 状态管理。
- **验收标准**：多轮对话刷新后历史记录与引用溯源不丢失；大文档上传后立即返回 `taskId` 且状态流转可观测。

### 阶段二：检索精度与可观测性增强
- **交付内容**：
  - 后端：在 `rag` 模块引入 `RerankService` 与 `/api/v1/kbs/{kbId}/search-debug` 单点检索调试接口；新增 `observability` Trace 记录。
  - 前端：上线检索调试面板、文档分块预览与引用溯源高亮展示。
- **验收标准**：可在调试面板查看向量/全文/精排各阶段得分与耗时；每次对话均生成完整 Trace 记录。

### 阶段三：Agent 扩展与质量保障
- **交付内容**：
  - 后端：扩展 `AgentTools` 支持 MCP 工具接入；使用 Testcontainers 补齐 `auth`、`kb`、`rag`、`session` 核心集成测试。
  - 部署：完善 `docker-compose.yml` 一键编排与健康检查，输出标准运维手册。
- **验收标准**：核心集成测试全部通过；三容器拓扑可通过 `docker compose up -d` 一键启动并通过 `/api/v1/health` 检查。
