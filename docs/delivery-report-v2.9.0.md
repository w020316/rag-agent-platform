# NexusRAG v2.9.0 体验修复交付与上线说明

日期：2026-12-25
对应输入：`NexusRAG_体验测试报告`（P0×1 / P1×9 / P2×12 / P3×5 共 27 项缺陷，F-01~F-09 缺失功能，C-01~C-11 缺失内容）

## 一、核心修复摘要

### 安全与权限
- **API Key（P0-01 / F-01）**：收敛为 `kb:read`（KB/文档/分块列表与文件只读接口）、`kb:search`（`search-debug`）、`chat:stream`（`/api/chat/stream`）三档精确白名单，非白名单一律 403；支持 `expiresAt` / `expiresInDays`、吊销与 `last_used_at` 节流更新；显式空 `scopes:[]` 或非法 scope 返回 400。注销接口强制 BCrypt 密码校验 + `confirmUsername` 精确大小写确认，拒绝 API Key 注销与多成员 OWNER 注销。
- **CORS 加固**：`allowCredentials=true` 下禁用任何带 `*` 的通配 Origin（忽略并 WARN），代码默认与 `render.yaml` 移除 `https://*.edgeone.app`，消除任意 EdgeOne 子域借 Cookie 跨站读取接口的风险。
- **VIEWER 写保护**：可提问、落库并管理本人会话（含重命名/置顶/标签/文件夹/消息反馈）与取消流；共享资源写、`/api/conversations/governance/**`、分享配置均被拒并按资源给中文原因；`UriUtils.decode` 路径归一化封堵 `%6b`/`%73`/`%2f`/反斜杠/分号绕过。
- **Security 过滤链**：自定义 Filter 以内置 `UsernamePasswordAuthenticationFilter` 为锚点链式注册并禁用 Servlet 容器重复注册；STATELESS 下放行 ASYNC/ERROR 重派发与 `/error`（初始未认证 REQUEST 仍 401），修复 SSE 完成后非干净 EOF 与 `ERR_INCOMPLETE_CHUNKED_ENCODING`。
- **限流**：分级桶（heavy/write/light）+ 认证/找回/分享端点独立桶，普通 GET 不再 30 次误杀；`forward-headers-strategy: native` 防伪造 XFF，`RATE_LIMIT_TRUST_XFF` 默认 false；有界 map CAS 限频清理防排序 DoS。
- **Trace / 评估 / 注销找回**：Trace 按本人及本租户管理者分级可见，支持删除与保留天数（默认 30 天）；评估改删/批删限本人或本租户管理者；`/api/auth/forgot` 恒定响应+BCrypt 抹平+60s 单账号冷却；邮件退信不熔断全局通道；OWNER 单条禁用保护；非全局 admin 不可重置全局 admin 密码。

### 数据完整性与评测
- **删库级联（P1-04 / F-03）**：事务内解绑会话 `kb_id`、Trace 记录 `kb_name` 快照后置空、清理评估/批次/明细/上传会话；新增 `GET /api/kb/{id}/deletion-impact` 影响预览、`DataIntegrityService` 启动孤儿清理与 Admin 孤儿巡检卡片。
- **评测重算（P1-08）**：后端统一计算 `Precision@K`（分母固定 K）与 `MRR`，忽略客户端伪造分，零标注返回 null，`metric_version='v2'`；校验标注 chunk 属于该 KB 与当前租户；Trace 转评测为未标注草稿。
- **阈值与精确代号豁免（P1-07）**：默认 `minScore=0.5` 不回调，精确代号命中豁免阈值过滤；前端取消「按相关性阈值过滤」显式传 `minScore:0`。
- **停止/断流落库一致性（P1-09）**：新增 `POST /api/chat/cancel`（严格数字参数校验），SSE 落库与实际发出的可见文本一致；已知限制：langchain4j `1.0.0-beta1` `TokenStream` 无取消 API，上游 LLM 流本身仍会自然跑完。
- **就绪探针**：`DatabaseSchemaInitializer` 完成 schema 与初始管理员检查后开 `SCHEMA_READY`；`/api/health/live` 立即 200，`/api/health` 未就绪返回 503 `INITIALIZING`、就绪且 DB 正常返回 200（与 `render.yaml` `healthCheckPath` 配合）。

### 体验与文案
- 侧栏历史区独立滚动、底部入口固定；列表 `AsyncListState` 三态（失败保留旧数据+重试）；全局限流横幅与 GET 429 退避去重；冷启动提示改为 2–4 分钟真实预期与 5 分钟唤醒重登；网关 WAF HTML 拦截分类提示。
- 审计日志补齐 14+ 类关键操作并支持分页/筛选/CSV 导出；导出文件名用会话标题并说明 PDF 打印另存；分享过期标识与去 `?password=`；`/help`、`/legal` 移除不存在的 `support@nexusrag.app`，主体/ICP 仅读 env（未配置显示「暂未公示」）；补 favicon、移动端公告改流内细条不遮输入、首页标题断词与顿号避头尾优化、EN 文案补充。

## 二、本地与隔离环境验证
- 后端 `mvn -B test`：130/130 通过（含安全过滤链装配、CORS 白名单、编码绕过、API Key scope、评估重算、就绪门控等）。
- `STATIC_EXPORT=true npm run build`：exit code 0，19/19 路由预渲染，`out/` 核心 HTML 齐全且内联正确 API base、无本地测试地址残留。
- 本地隔离 PostgreSQL 16.6 + pgvector 0.8.6 + Mock LLM（仅 127.0.0.1）：API E2E 35/35、重启幂等 4/4、SSE 干净 EOF 回归 10/10、Chrome 浏览器 UI 12/12，后端日志 0 ERROR。详细证据见本地 `deliverables/gstack/`（不入库）。

## 三、上线后验证与回滚要点
- **匿名客观指纹**：
  - 后端 `GET /api/health/live` 由旧版 401 变为 200 `{"status":"UP"}`；`/api/health` 稳定 200 `db=UP`。
  - CORS 验证：`Origin: https://nexusrag-app.onrender.com` 返回正常 ACAO；`Origin: https://any-random.edgeone.app` 不再返回 ACAO。
  - Render 前端 `nexusrag-app.onrender.com` 与 Vercel `rag-agent-platform-ten.vercel.app`：layout chunk hash 变化且含 `v2.9.0`，`/help/`、`/legal/` 不含 `support@nexusrag.app`。
- **回滚**：优先 Render/Vercel Dashboard 回滚到上一部署版本（分钟级），或 `git revert` 后重新推送。注意：回滚后端到不识別 `scopes`/`expires_at` 的旧代码前，应在 Supabase 执行 `UPDATE api_key SET revoked=TRUE WHERE revoked=FALSE;` 吊销现有 API Key（防旧 Key 权限回弹/过期 Key 复活），新数据库列保留不影响旧代码启动。
