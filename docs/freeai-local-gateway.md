# 接入 freeai 本地免费网关（本地开发 / 自建）

`freeai` 是一个本地网关：它读取 [awesome-free-ai-apis](https://github.com/RitOnchain/awesome-free-ai-apis) 的免费 AI 接口清单，对外暴露 **OpenAI 兼容**接口（`/v1/chat/completions`、`/v1/embeddings`、`/v1/models`），并在上游 429 / 5xx / 超时时**自动切换下一个免费通道**。

本项目所有模型调用都走 OpenAI 兼容协议，因此**不需要改任何业务代码**，只改环境变量即可接入。

> ⚠️ 仅适用于本机开发 / 自建部署。本项目的 Render 线上实例访问不到你电脑上的 `127.0.0.1:8787`；线上继续使用 Render 上配置的 `AI_*` 环境变量（SiliconFlow 等），不要在 Render 上把它指向 localhost。

## 1. 启动网关

```bash
# 在 freeai 目录（与 freeai.py 同级）
python freeai.py serve --port 8787
# 打开 http://127.0.0.1:8787/ 可看到当前可用通道；/health 可探活
```

零密钥通道（2026-12-17 实测本机可用）：`blockrun`、`kilo-ai-gateway`、`ovh-ai-endpoints`。
想加更多免费额度：给网关所在 shell 设置 `<服务商ID大写>_API_KEY`（如 `GROQ_API_KEY`）后重启网关，网关会自动优先使用。

## 2. 配置环境变量

方式 A（推荐，**全部**走免费网关：对话 + Embedding）：

```bash
AI_BASE_URL=http://127.0.0.1:8787/v1
AI_API_KEY=freeai
AI_CHAT_MODEL=freeai/auto

AI_EMBEDDING_BASE_URL=http://127.0.0.1:8787/v1
AI_EMBEDDING_API_KEY=freeai
AI_EMBEDDING_MODEL=freeai/auto
```

方式 B（只把**对话**切到网关，Embedding 保留原来的 SiliconFlow 等服务）：

```bash
AI_BASE_URL=http://127.0.0.1:8787/v1
AI_API_KEY=freeai
AI_CHAT_MODEL=freeai/auto
# AI_EMBEDDING_* 保持原值不变
```

方式 C（指定某个通道/模型，不经自动路由）：

```bash
AI_CHAT_MODEL=blockrun/nvidia/nemotron-3.5-lightning     # 免密钥、无公布上限
# 或 AI_CHAT_MODEL=ovh-ai-endpoints/DeepSeek-V4.1-Flash-1017
# 或 AI_CHAT_MODEL=ovh-ai-endpoints/gpt-oss-120b
```

方式 D（推荐：主通道 + 免费备用通道，`AI_FALLBACKS`，v2.8.0）：

主通道仍由 `AI_BASE_URL / AI_API_KEY / AI_CHAT_MODEL`（以及 `AI_EMBEDDING_*`）决定；新增的
`AI_FALLBACKS` 声明「主通道失败时按顺序尝试」的备用通道（分号分隔，条目格式
`name|baseUrl|apiKey|chatModel|embeddingModel`，`embeddingModel` 可空）。主通道遇到
429 / 5xx / 超时 / 连接失败时自动切换下一个通道，并把故障通道放进冷却
（优先遵循上游 `Retry-After`，默认 60s，上限 300s；全部通道都在冷却时仍会按顺序兜底尝试）。

```bash
# 主通道保持生产/稳定服务（例如 SiliconFlow），备用通道接本机 freeai 网关 + Groq 免费额度
AI_BASE_URL=https://api.siliconflow.cn/v1
AI_API_KEY=sk-your-key
AI_CHAT_MODEL=Qwen/Qwen2.5-7B-Instruct
AI_FALLBACKS=freeai|http://127.0.0.1:8787/v1|freeai|freeai/auto|freeai/auto;groq|https://api.groq.com/openai/v1|gsk_xxx|llama-3.3-70b-versatile|
```

注意事项：

- **`freeai` 这条通道只在本地/自建部署有意义**（`127.0.0.1` 在 Render 上不可达），线上不要把本地网关写进 Render 环境变量；
- **免密钥 / 免费额度通道不要发送敏感数据**：`freeai` 的匿名通道与各家免费层通常有日志留存或限流策略，
  仅建议作为「主通道限流时的降级兜底」，生产主通道保持自己的付费/稳定 Key；
- Embedding 只有配置了 `embeddingModel` 的备用通道才会参与向量化故障转移；换 embedding 维度须按既有流程重建向量表；
- 通过 `GET /api/ai/providers`（需登录，不返回 `apiKey`/`baseUrl`）或前端「检索调试」页的
  「模型通道状态」区块查看每个通道的 `UP / COOLING / DOWN` 与冷却剩余时间。

### 模型名规则

| 写法 | 网关行为 |
|---|---|
| `freeai/auto` 或 `auto` | 自动路由：已配 key 的服务商 → `blockrun` → `kilo-ai-gateway` → `ovh-ai-endpoints`，429/5xx 自动换下一个 |
| `<服务商id>/<模型id>` | 只走该服务商（如 `blockrun/nvidia/minimax-m3.1-flash`、`ovh-ai-endpoints/bge-m3`） |
| 模型关键词 | 在所有可用通道里模糊匹配；多个候选自动接力 |

## 3. Embedding 说明（重要）

- 本项目向量列是 `vector(1024)`，只有 1024 维的 embedding 模型可直接匹配。网关默认的免费 embedding 是 **OVH `bge-m3`（1024 维）**，维度一致，不需要重建表；
- OVH 匿名限额为 **每 IP 每模型 2 次/分钟**（`freeai` 已把 OVH 改为默认直连以拿到独立额度，并在 429 时改走另一条网络路径重试）。LangChain4j 的 `embedAll` 会把整篇文档的分块放进一次请求，正常轻量本地开发够用，但**大批量导入会触发 429**（`DocumentIngestService.embedWithRetry` 3 次重试后报错）；
- 因此：**Embedding 建议只在本地联调阶段走免费网关，生产保持 SiliconFlow / 其他稳定 Key**；或给网关配置带 embedding 的服务商 key（如 `GOOGLE_AI_STUDIO_API_KEY`、`COHERE_API_KEY`、`VOYAGE_API_KEY`、`JINA_API_KEY` 等）让 `freeai/auto` 优先用它们。

## 4. 验证清单

```bash
# 1) 网关直连探活
curl --noproxy '*' http://127.0.0.1:8787/health

# 2) 模拟本项目请求形状：对话（非流式 / 流式）与 embedding
curl --noproxy '*' http://127.0.0.1:8787/v1/chat/completions \
  -H "Content-Type: application/json" -H "Authorization: Bearer freeai" \
  -d '{"model":"freeai/auto","messages":[{"role":"user","content":"只回答：OK"}]}'

curl --noproxy '*' -N http://127.0.0.1:8787/v1/chat/completions \
  -H "Content-Type: application/json" -H "Authorization: Bearer freeai" \
  -d '{"model":"freeai/auto","stream":true,"messages":[{"role":"user","content":"从1数到5"}]}'

curl --noproxy '*' http://127.0.0.1:8787/v1/embeddings \
  -H "Content-Type: application/json" -H "Authorization: Bearer freeai" \
  -d '{"model":"freeai/auto","input":["rag 检索测试"]}'

# 3) 启动后端看启动日志里的 embedding 模型名与 AI 调用日志（langchain4j log-requests: true）
```

## 5. 常见问题

| 现象 | 处理 |
|---|---|
| 网关返回 400 `没有可用的候选通道` | 检查网关是否在跑；`freeai list --usable` 看可用通道；模型名写 `freeai/auto` |
| 网关返回 503 `所有候选通道都失败了` | 看响应里的 `error.message`（会列出每个候选的失败原因，如 429）；等冷却时间后重试，或给网关配几个厂商 key 扩大候选池 |
| 后端连接网关超时/拒绝 | 确认网关监听 `127.0.0.1:8787`；网关默认只监听本机，后端同机运行无需改 host |
| Embedding 维度报错 | 确认 `AI_EMBEDDING_MODEL` 指向 1024 维模型（如 `freeai/auto`→`bge-m3`）；换维度必须按项目既有流程重建向量表 |
| 想用生产 Render 也走免费网关 | 不建议把匿名免费网关直接暴露公网（限流按 IP、可能被滥用）；生产保持独立 Key 更稳 |
