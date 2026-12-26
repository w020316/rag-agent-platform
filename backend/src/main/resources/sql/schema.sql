-- Enable pgvector extension (Supabase supports this natively)
CREATE EXTENSION IF NOT EXISTS vector;

-- Users & Multi-tenant isolation
CREATE TABLE IF NOT EXISTS sys_user (
    id BIGSERIAL PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    email VARCHAR(128),
    tenant_id BIGINT NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 用户角色（管理员控制台，M-1）：admin 可访问 /api/admin/**
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS role VARCHAR(16) NOT NULL DEFAULT 'user';
-- 最后登录时间（管理员用户管理展示，P1-N2）
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;
-- 账号启停（运维治理）：禁用后禁止登录且现有 Token 失效
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS disabled BOOLEAN NOT NULL DEFAULT FALSE;
-- 租户内角色（团队协作）：OWNER / ADMIN / MEMBER / VIEWER；存量用户默认为各自租户的所有者
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS tenant_role VARCHAR(16) NOT NULL DEFAULT 'OWNER';
-- 成员在租户内的档案：部门与备注（MF-5，接受邀请时从邀请带入，管理员也可维护）
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS department VARCHAR(64);
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS note VARCHAR(255);

-- 操作审计日志（运维治理）：记录管理员与租户管理者的关键操作
CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    actor_id BIGINT,
    actor_name VARCHAR(64),
    action VARCHAR(64) NOT NULL,
    target_type VARCHAR(32),
    target_id VARCHAR(64),
    detail TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_log_tenant_created ON audit_log (tenant_id, created_at DESC);

-- 租户邀请码（团队协作）：注册时凭邀请码加入已有租户
CREATE TABLE IF NOT EXISTS tenant_invite (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(32) NOT NULL UNIQUE,
    role VARCHAR(16) NOT NULL DEFAULT 'MEMBER',
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP NOT NULL,
    used_by BIGINT,
    used_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_tenant_invite_tenant ON tenant_invite (tenant_id, created_at DESC);

-- Knowledge Base
CREATE TABLE IF NOT EXISTS knowledge_base (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    owner_id BIGINT NOT NULL,
    name VARCHAR(128) NOT NULL,
    description TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 知识库高级配置（M-4）：分块大小与重叠可按知识库自定义
ALTER TABLE knowledge_base ADD COLUMN IF NOT EXISTS chunk_size INT NOT NULL DEFAULT 500;
ALTER TABLE knowledge_base ADD COLUMN IF NOT EXISTS chunk_overlap INT NOT NULL DEFAULT 80;

-- Document
CREATE TABLE IF NOT EXISTS kb_document (
    id BIGSERIAL PRIMARY KEY,
    kb_id BIGINT NOT NULL REFERENCES knowledge_base(id) ON DELETE CASCADE,
    tenant_id BIGINT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_type VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- PENDING, PROCESSING, READY, FAILED
    chunk_count INT NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 文档原始内容留档（M-6）：支撑失败重试与重建索引
ALTER TABLE kb_document ADD COLUMN IF NOT EXISTS file_content BYTEA;
-- 总切片数（进度条与预计剩余）：切片完成后回写，chunk_count 为已完成数
ALTER TABLE kb_document ADD COLUMN IF NOT EXISTS total_chunks INT NOT NULL DEFAULT 0;
-- 文档失败原因（v2.8.0）：异步索引失败/解析失败的友好文案回写，前端文档列表可直接展示
ALTER TABLE kb_document ADD COLUMN IF NOT EXISTS error_message TEXT;

-- Document Chunks with pgvector (1024 dims for BAAI/bge-m3) + tsvector for hybrid search
CREATE TABLE IF NOT EXISTS kb_chunk (
    id BIGSERIAL PRIMARY KEY,
    doc_id BIGINT NOT NULL REFERENCES kb_document(id) ON DELETE CASCADE,
    kb_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    chunk_index INT NOT NULL,
    content TEXT NOT NULL,
    embedding vector(1024),
    content_tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_kb_chunk_embedding ON kb_chunk USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
CREATE INDEX IF NOT EXISTS idx_kb_chunk_tsv ON kb_chunk USING gin (content_tsv);
CREATE INDEX IF NOT EXISTS idx_kb_chunk_kb_tenant ON kb_chunk (kb_id, tenant_id);

-- Chat Session & Messages
CREATE TABLE IF NOT EXISTS chat_session (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    kb_id BIGINT,
    title VARCHAR(128) NOT NULL DEFAULT '新对话',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS chat_message (
    id BIGSERIAL PRIMARY KEY,
    session_id BIGINT NOT NULL REFERENCES chat_session(id) ON DELETE CASCADE,
    role VARCHAR(16) NOT NULL, -- user, assistant, tool
    content TEXT NOT NULL,
    citations JSONB,
    token_usage INT DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Conversations & Messages
CREATE TABLE IF NOT EXISTS conversation (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    kb_id BIGINT,
    title VARCHAR(128) NOT NULL DEFAULT '新对话',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_conversation_tenant_user ON conversation (tenant_id, user_id);

-- 对话置顶（M-9）
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE;
-- 会话公开分享（分享只读链接）：token 为空表示未分享
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS share_token VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversation_share_token ON conversation (share_token) WHERE share_token IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_sys_user_username_lower ON sys_user (LOWER(username));

CREATE TABLE IF NOT EXISTS message (
    id BIGSERIAL PRIMARY KEY,
    conversation_id BIGINT NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    role VARCHAR(16) NOT NULL, -- user, assistant, tool
    content TEXT NOT NULL,
    citations JSONB,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 工具调用过程持久化（M-1）：历史会话可回溯 Agent 推理过程
ALTER TABLE message ADD COLUMN IF NOT EXISTS tool_calls JSONB;

-- 回答反馈闭环（点赞/点踩）：like / dislike，NULL 表示未反馈
ALTER TABLE message ADD COLUMN IF NOT EXISTS feedback VARCHAR(16);

-- 管理员账号种子（v2.8.0 / P2-12 起不再在 SQL 中写入任何默认密码）
-- 初始管理员由 DatabaseSchemaInitializer 创建：密码取 ADMIN_INIT_PASSWORD，未设置则随机生成并仅在启动日志打印一次
-- 已存在管理员账号的线上数据库不会被修改（不要在此处重置任何既有密码哈希）

-- RAG Observability Traces
CREATE TABLE IF NOT EXISTS rag_trace (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    conversation_id BIGINT,
    kb_id BIGINT,
    query TEXT NOT NULL,
    retrieved_chunk_ids JSONB,
    rerank_scores JSONB,
    latency_ms BIGINT NOT NULL DEFAULT 0,
    token_usage INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rag_trace_tenant_created ON rag_trace (tenant_id, created_at DESC);
ALTER TABLE rag_trace ADD COLUMN IF NOT EXISTS kb_name VARCHAR(128);
ALTER TABLE rag_trace ADD COLUMN IF NOT EXISTS answer_preview TEXT;
ALTER TABLE rag_trace ADD COLUMN IF NOT EXISTS retrieval_ms BIGINT;
ALTER TABLE rag_trace ADD COLUMN IF NOT EXISTS ttft_ms BIGINT;
ALTER TABLE rag_trace ADD COLUMN IF NOT EXISTS tool_calls_json TEXT;

-- Registered MCP Tools
CREATE TABLE IF NOT EXISTS mcp_tool (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL DEFAULT 0,
    name VARCHAR(128) NOT NULL,
    description TEXT,
    endpoint_url VARCHAR(512) NOT NULL,
    method VARCHAR(16) NOT NULL DEFAULT 'POST',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, name)
);

-- MCP 工具进阶配置（M-11）：自定义请求头与超时
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS headers TEXT;
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS timeout_ms INT NOT NULL DEFAULT 10000;
-- MCP 工具启停（P2-7）：禁用后 Agent 不再加载/调用该工具，可在不注销的情况下灰度下线
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE;
-- MCP 工具参数 Schema（JSON Schema 文本）：Agent 据此构造调用参数，试运行可生成示例参数
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS input_schema TEXT;
-- MCP 传输与远端工具名（v2.10.0）：transport = http / streamable_http / sse / stdio
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS transport VARCHAR(32) NOT NULL DEFAULT 'http';
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS remote_tool_name VARCHAR(128);
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS command_config TEXT;

-- 清理指向保留域的示例预置工具（C-15：get_weather 等必然失败的演示工具）
DELETE FROM mcp_tool WHERE endpoint_url LIKE '%api.example.com%';

-- 检索评估沉淀（M-10）
CREATE TABLE IF NOT EXISTS rag_eval (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    kb_id BIGINT,
    query TEXT NOT NULL,
    top_k INT NOT NULL DEFAULT 5,
    annotations JSONB,
    precision_k DOUBLE PRECISION,
    mrr DOUBLE PRECISION,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rag_eval_tenant_created ON rag_eval (tenant_id, created_at DESC);
ALTER TABLE rag_eval ADD COLUMN IF NOT EXISTS retrieved_chunk_ids JSONB;
ALTER TABLE rag_eval ADD COLUMN IF NOT EXISTS annotated_count INT;
ALTER TABLE rag_eval ADD COLUMN IF NOT EXISTS metric_version VARCHAR(16) DEFAULT 'legacy';

-- 开放 API Key 管理（M-12）
CREATE TABLE IF NOT EXISTS api_key (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    name VARCHAR(128) NOT NULL,
    key_prefix VARCHAR(16) NOT NULL,
    key_hash VARCHAR(128) NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    last_used_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_api_key_hash ON api_key (key_hash);
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS scopes VARCHAR(255) NOT NULL DEFAULT 'kb:read,kb:search,chat:stream';
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP;
-- API Key 生命周期（MF-6）：累计调用次数、按月配额与当月已用量（monthly_quota NULL 表示不限）
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS call_count BIGINT NOT NULL DEFAULT 0;
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS monthly_quota INT;
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS monthly_used INT NOT NULL DEFAULT 0;
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS quota_month VARCHAR(7);

/* ========================= v1.9.0 扩展 ========================= */

-- 用户资料：昵称与头像（头像使用内置预设标识，避免二进制存储）
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS nickname VARCHAR(64);
ALTER TABLE sys_user ADD COLUMN IF NOT EXISTS avatar VARCHAR(32);

-- 登录设备/会话管理：JWT jti 对应一条会话记录，可单独吊销
CREATE TABLE IF NOT EXISTS sys_session (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    jti VARCHAR(64) NOT NULL UNIQUE,
    user_agent VARCHAR(255),
    ip VARCHAR(64),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_sys_session_user ON sys_session (user_id, created_at DESC);

-- 自助找回密码令牌（邮件服务未配置时仅管理员重置通道可用）
CREATE TABLE IF NOT EXISTS password_reset_token (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    token VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMP NOT NULL,
    used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_password_reset_token ON password_reset_token (token);

-- 运行时配置（管理员可在控制台调整阈值/限流，无需改环境变量重启）
CREATE TABLE IF NOT EXISTS sys_config (
    config_key VARCHAR(64) PRIMARY KEY,
    config_value TEXT,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO sys_config (config_key, config_value)
VALUES ('rag.retrieval.min-score', '0.5'), ('rate.limit.per-minute', '30'), ('trace.retention.days', '30')
ON CONFLICT (config_key) DO NOTHING;
-- v2.8.0：相关性阈值默认值 0.2 → 0.5（0.5*向量余弦 + 0.5*词法重叠口径下，0.42 左右的低相关引用不再进入引用）
-- 仅当仍为旧默认值 0.2 时迁移，保留管理员在运行期自定义过的阈值
UPDATE sys_config SET config_value = '0.5'
WHERE config_key = 'rag.retrieval.min-score' AND config_value = '0.2';

-- 文档版本（覆盖更新时递增）与更新时间
ALTER TABLE kb_document ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;
ALTER TABLE kb_document ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP;

-- 大文件分片上传会话（分片文件落盘，complete 时组装）
CREATE TABLE IF NOT EXISTS kb_upload_session (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    kb_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size BIGINT NOT NULL,
    total_parts INT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE kb_upload_session ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'UPLOADING';
ALTER TABLE kb_upload_session ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;

-- 会话文件夹与标签
CREATE TABLE IF NOT EXISTS conversation_folder (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    name VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_conversation_folder_user ON conversation_folder (tenant_id, user_id);
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS folder_id BIGINT;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS tag VARCHAR(32);

-- 分享增强：有效期 / 访问密码 / 访问统计
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS share_expires_at TIMESTAMP;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS share_password_hash VARCHAR(255);
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS share_view_count INT NOT NULL DEFAULT 0;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS share_last_viewed_at TIMESTAMP;

-- 邀请备注与部门
ALTER TABLE tenant_invite ADD COLUMN IF NOT EXISTS note VARCHAR(255);
ALTER TABLE tenant_invite ADD COLUMN IF NOT EXISTS department VARCHAR(64);
ALTER TABLE tenant_invite ADD COLUMN IF NOT EXISTS email VARCHAR(128);
-- 邀请软撤销（MF-5 邀请历史保留 REVOKED 记录）
ALTER TABLE tenant_invite ADD COLUMN IF NOT EXISTS revoked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tenant_invite ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMP;

-- 批量回归评测：批次与逐题结果
CREATE TABLE IF NOT EXISTS rag_eval_batch (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    kb_id BIGINT,
    name VARCHAR(128) NOT NULL,
    top_k INT NOT NULL DEFAULT 5,
    item_count INT NOT NULL DEFAULT 0,
    avg_precision DOUBLE PRECISION,
    avg_mrr DOUBLE PRECISION,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rag_eval_batch_tenant ON rag_eval_batch (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS rag_eval_batch_item (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES rag_eval_batch(id) ON DELETE CASCADE,
    query TEXT NOT NULL,
    expected_chunk_ids JSONB,
    hit_chunk_ids JSONB,
    precision_k DOUBLE PRECISION,
    mrr DOUBLE PRECISION,
    latency_ms BIGINT
);


