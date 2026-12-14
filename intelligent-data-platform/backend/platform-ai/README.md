# platform-ai（AI 平台代理）

## 职责

`/api/v1/ai/**` 通用反向代理（契约 §9）→ ai-api（AI_API_BASE_URL）：
models/embedding/knowledge-bases/documents/rag/agents/workflows/ask-data/chat/prompts/logs。
Java 不读写 ai_* 表（表所有权归 ai-api，契约 §7）；NL2SQL 的 sqlglot 强校验在 ai-api 侧执行。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| AI_API_BASE_URL | http://ai-api:8001 | ai-api 服务地址 |

读超时 300s（RAG 检索 + LLM 生成为长耗时请求）；连接 3s。

## 转发语义

- catch-all `@RequestMapping("/api/v1/ai/**")`，透传 HTTP 方法、query、原始请求体字节；
- 透传请求头白名单：`Authorization`、`X-User-Id`、`X-Username`、`Content-Type`、`Accept`；
- **documents multipart 上传原样转发**（`POST /ai/documents/upload` 以原始字节 +
  原 Content-Type（含 boundary）透传，不解析表单）；
- 上游已是统一 R 包络 → 原样透传，不二次包装；
- 连接失败/超时/未配置 → HTTP 503 + `{"code":50300,...}`（契约 §5）。

## 权限（与 05_seed.sql ai:* 一致）

`AiPermissionResolver` 按「首段路径 + 方法」校验 authorities（等价 @PreAuthorize，40300）：

| 首段 | GET | POST | PUT | DELETE |
| --- | --- | --- | --- | --- |
| models | ai:model:list | create（`*/test`、`*/chat` → ai:model:test） | edit | delete |
| embedding | ai:embedding:list | create | edit | delete |
| knowledge-bases | ai:knowledge:list | create | edit | delete |
| documents | ai:document:list | ai:document:upload | upload | ai:document:delete |
| rag | ai:rag:config | ai:rag:query | config | config |
| agents | ai:agent:list | ai:agent:execute | edit | delete |
| workflows | ai:workflow:list | ai:workflow:edit | edit | edit |
| ask-data | ai:askdata:query（任意方法） | | | |
| chat | ai:chat:list | ai:chat:query | query | ai:chat:delete |
| prompts | ai:prompt:list | create | edit | delete |
| logs | ai:log:list（任意方法） | | | |

未知首段拒绝（40300）。

## 说明与偏差

- 代理为同步全量缓冲转发（body 读入内存），文档上传受 ai-api 100MB 限制约束；
  如需流式大文件上传可后续改分块透传（当前开发规模不做）。
- SSE 流式响应不缓冲透传（ai-api 当前提供同步 JSON 接口，services/ai-api/README.md 口径）。

## 测试

```bash
mvn -pl platform-ai test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

覆盖：透传（状态/包络/URL/query）、documents multipart 原始字节、
models test/chat 权限特判、50300 降级、40300、控制器 MockMvc。
