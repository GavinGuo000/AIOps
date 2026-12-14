# ai-api（LLMOps 服务，端口 8001）

IDAP 智能数据平台 LLMOps 域 API：模型/Embedding 配置、知识库与文档索引、RAG 查询、
LangGraph Agent（data/sql/knowledge/report）、智能问数（NL2SQL）、多轮对话、提示词模板、执行日志。
核心算法由 `ai-platform` 库提供（源码加载，不打包安装）；`ai_*` 11 张表归本服务读写。

## 运行

### 本地开发（monorepo）

```bash
cd intelligent-data-platform/services/ai-api
pip install -r requirements.txt
# 必需环境变量（密钥一律环境变量，禁止入库/硬编码）
export JWT_SECRET=<与 Java 后端共享的 HS256 密钥，≥32 字节>
export POSTGRES_HOST=127.0.0.1 POSTGRES_PASSWORD=<密码>
export AI_PLATFORM_ROOT=../../ai-platform   # 缺省按仓库相对路径自动定位
uvicorn app.main:app --host 0.0.0.0 --port 8001
```

启动不连库（engine 惰性创建）；PostgreSQL 不可达时业务接口返回 50300，`/health` 正常响应。

### Docker（构建上下文 = 仓库根）

```bash
cd intelligent-data-platform
docker build -f services/ai-api/Dockerfile -t idap/ai-api:1.0.0 .
docker run -p 8001:8001 --env-file .env idap/ai-api:1.0.0
```

### 测试

```bash
cd services/ai-api
python3 -m unittest discover -s tests -t .   # security/response 纯标准库，本地必跑
pytest tests                                  # 完整套件（需安装 requirements，CI/Docker 运行）
```

## 环境变量（默认值见 app/core/config.py 与仓库 .env.example）

| 变量 | 说明 |
| --- | --- |
| `JWT_SECRET` / `JWT_EXPIRE_MINUTES` | 与 Java 认证服务共享的 HS256 密钥 / 联调签发有效期 |
| `POSTGRES_HOST/PORT/DB/USER/PASSWORD` | PostgreSQL（ai_* 表） |
| `DB_CONNECT_TIMEOUT/DB_POOL_SIZE/DB_MAX_OVERFLOW` | 连接超时（默认 3s）与连接池 |
| `UPLOAD_DIR` / `MAX_UPLOAD_MB` | 文档本地存储目录 / 上传上限（默认 50MB） |
| `VECTOR_STORE` / `EMBEDDING_DIM` | pgvector（默认）/ milvus / memory；维度须与向量列一致（768） |
| `MILVUS_HOST` / `MILVUS_PORT` | VECTOR_STORE=milvus 时使用 |
| `LLM_PROVIDER` / `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | 数据库无模型配置行时的环境兜底 |
| `EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` / `RERANKER_PROVIDER` | Embedding/重排环境兜底 |
| `DORIS_FE_HOST` / `DORIS_HTTP_PORT` / `DORIS_READONLY_USER` / `DORIS_READONLY_PASSWORD` | Doris FE HTTP 只读通道 |
| `ASK_DATA_DATABASE` / `ASK_DATA_MAX_ROWS` / `ASK_DATA_TIMEOUT_SECONDS` | 问数默认库与服务端上限 |
| `ASK_DATA_ALLOWED_TABLES` / `ASK_DATA_ALLOWED_COLUMNS` | 表级白名单（逗号分隔）/ 字段级白名单（JSON） |
| `LANGFUSE_HOST` / `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | 可选；未配置降级本地 ai_execution_log |
| `APP_ENV` / `LOG_LEVEL` / `SERVICE_NAME` / `SERVICE_VERSION` | 运维标识 |

模型/Embedding 配置的密钥只存环境变量名（`api_key_env`），运行时按名读取。

## API 列表（前缀 /api/v1，统一 JWT Bearer 认证）

统一响应 `{code,message,data,timestamp,traceId}`；HTTP 状态码 = code//100；
分页 `page`(从 1 开始)/`size` → `data={records,total,page,size}`；
traceId 透传上游合法 `X-Trace-Id`（≤64 字符 `[A-Za-z0-9-]`），响应头回写。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET/POST | `/models` | 模型配置分页列表 / 创建 |
| GET/PUT/DELETE | `/models/{id}` | 详情 / 更新 / 逻辑删除 |
| POST | `/models/{id}/test` | 连通性测试（不可达 50300） |
| POST | `/models/{id}/chat` | 模型直连对话（调试） |
| GET/POST | `/embedding/configs` | Embedding 配置列表 / 创建 |
| GET/PUT/DELETE | `/embedding/configs/{id}` | 详情 / 更新 / 逻辑删除 |
| POST | `/embedding/embed` | 批量文本向量化 |
| POST | `/embedding/validate` | 向量维度校验 |
| GET/POST | `/knowledge-bases` | 知识库列表 / 创建（id 即向量 collection） |
| GET/PUT/DELETE | `/knowledge-bases/{id}` | 详情 / 更新 / 级联逻辑删除 |
| POST | `/documents/upload` | 上传（multipart：file/kb_id/chunk_size/chunk_overlap，后台索引） |
| GET | `/documents` | 文档分页（kb_id/status 过滤） |
| GET | `/documents/{id}` | 文档详情 |
| GET | `/documents/{id}/chunks` | 切片分页（不含向量） |
| POST | `/documents/{id}/reindex` | 重建索引（后台） |
| DELETE | `/documents/{id}` | 删除文档（级联切片/向量） |
| GET | `/documents/{id}/status` | 索引状态机查询 |
| POST | `/rag/query` | RAG 查询（Top-K/阈值/文档过滤/多轮/改写/重排） |
| GET | `/agents` | Agent 列表 |
| GET | `/agents/{code}` | Agent 详情 |
| POST | `/agents/{code}/run` | 运行（thread_id 会话隔离；waiting_confirm 暂停） |
| POST | `/agents/{code}/confirm` | 人工确认（归属校验） |
| GET | `/agents/{code}/tools` | 工具白名单（风险级别/确认标记） |
| GET | `/agents/runs/{thread_id}/state` | 检查点状态（agent_code 可选） |
| POST | `/ask-data` | 智能问数（身份取 JWT；白名单/只读/脱敏/审计） |
| GET | `/ask-data/metadata` | Doris 表结构（database/tables） |
| GET | `/ask-data/history` | 问数历史（非 admin 仅本人） |
| GET/POST | `/chat/sessions` | 会话列表（仅本人）/ 创建 |
| GET/PUT/DELETE | `/chat/sessions/{id}` | 详情 / 改标题 / 级联删除 |
| GET/POST | `/chat/sessions/{id}/messages` | 消息分页 / 发送（Agent→RAG→直连三分支） |
| POST | `/chat/messages/{id}/feedback` | 消息反馈（1 赞 / -1 踩） |
| GET/POST | `/prompts` | 模板分页 / 创建 |
| GET | `/prompts/templates` | 内置模板 + 数据库覆盖标记 |
| GET/PUT/DELETE | `/prompts/{id}` | 详情 / 更新（content 变更自动升版）/ 删除 |
| GET | `/logs` | 执行日志分页（非 admin 仅本人；scene/status/trace_id/agent_code 过滤） |
| GET | `/logs/{id}` | 日志详情（归属校验） |
| GET | `/health` | 健康检查（免认证，含 db 连通性探测） |
| GET | `/metrics` | Prometheus 指标（免认证） |

错误码：200 成功；40000 参数/业务错误；40100 未认证；40300 无权限/身份不一致/工具越权；
40400 不存在；50300 依赖服务（DB/LLM/Embedding/Doris/向量存储）不可达；50000 内部错误。

## 与契约的偏差说明

1. **JWT 用标准库实现**：版本矩阵未含 PyJWT，`app/core/security.py` 以 hmac/hashlib/base64
   实现 HS256 签发与校验，载荷与 Java JwtUtil 对齐（sub/username/roles/jti/iat/exp）。
2. **Doris 走 FE HTTP Query API**：版本矩阵未含 MySQL 驱动，只读查询使用
   `POST /api/query/{db}`（Basic Auth 只读账号），与 Java JDBC 只读策略一致。
3. **Langfuse 走 HTTP Ingestion API**：未引入 langfuse SDK，配置存在时直接上报
   `/api/public/ingestion`，失败降级本地 ai_execution_log。
4. **local-hashing Embedding 为降级实现**：`EMBEDDING_PROVIDER=local` 时以确定性哈希
   生成向量（仅开发/测试），生产使用 ollama/openai_compatible。
5. **未直接使用 langchain**：Agent 编排仅依赖 langgraph 0.0.30（契约矩阵内）。
6. **knowledge-base 连字符目录桥接**：经 `compat.load_hyphen_package("knowledge-base",
   "knowledge_base")` 加载；ai-platform 根经 `AI_PLATFORM_ROOT` 加入 sys.path。
7. **文档本地存储**：上传文件存 `UPLOAD_DIR/kb_{id}/`（生产挂载持久卷）；
   MinIO knowledge 桶为规划目标，当前未接入。
8. **响应 data 字段为 snake_case**：ORM 列名直出（与 Java 侧 camelCase 的差异由网关/前端适配）。
9. **上传切片参数覆盖知识库默认**：ai_document 无切片参数列，upload 显式传入的
   chunk_size/chunk_overlap 会更新所属知识库的默认值。