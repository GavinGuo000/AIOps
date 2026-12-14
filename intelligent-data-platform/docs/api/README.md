# IDAP API 文档

统一约定（详见 [工程契约](../development/engineering-contracts.md) §5/§6/§9）：

- 前缀 `/api/v1/`；统一响应 `{code, message, data, timestamp, traceId}`；成功 code=200。
- 认证：`POST /api/v1/auth/login` 获取 JWT，后续请求头 `Authorization: Bearer <token>`。
- 错误码：400xx 业务错误、40100 未认证、40300 无权限、40400 不存在、50300 上游服务未连接、50000 内部错误。
- 分页：请求 `page`（从 1）/`size`；响应 data=`{records, total, page, size}`。
- 在线文档（服务启动后可用）：
  - Java 后端 Swagger：`http://localhost:8080/swagger-ui.html`
  - ML API：`http://localhost:8002/docs`
  - Model Serving：`http://localhost:8003/docs`
  - AI API：`http://localhost:8001/docs`

## 端点目录（Java 管理后端，/api/v1 前缀省略）

| 域 | 端点 | 说明 |
| --- | --- | --- |
| 认证 | POST /auth/login、POST /auth/logout、GET /auth/me | JWT 登录/登出/当前用户 |
| 系统 | /system/users、/system/roles、/system/permissions、/system/menus、/system/logs | 用户/角色/权限/菜单/操作日志 CRUD |
| 首页 | GET /dashboard/overview | 三平台真实统计+服务连通状态 |
| 数据源 | /datasources CRUD、POST /{id}/test、GET /{id}/databases、/{id}/tables、/{id}/columns | MySQL/PostgreSQL 元数据 |
| 采集 | /ingestion/tasks CRUD、POST /{id}/start、/{id}/stop、GET /{id}/status、/{id}/logs | Flink CDC（经 SQL Gateway） |
| Kafka | /kafka/topics、/{name}/partitions、/consumer-groups、/lag、/messages | Topic 管理与消息查看 |
| 实时 | /streaming/jobs CRUD、POST /{id}/submit、/{id}/stop、GET /{id}/status、/{id}/logs、GET /streaming/flink/overview | Flink REST 作业管理 |
| 湖仓 | /lakehouse/catalogs、/{id}/databases、/{id}/tables、GET /tables/{id}、POST /query、GET /tables/{id}/preview、POST /tables/{id}/maintenance | Iceberg JdbcCatalog 元数据/预览/维护 |
| 离线 | /batch/jobs CRUD、POST /{id}/submit、/{id}/stop、GET /{id}/status、/{id}/logs | Spark Standalone REST |
| 数据服务 | GET /serving/doris/databases、/tables、/table-schema、POST /serving/query、GET /query-history、POST /stream-load | Doris 只读查询+Stream Load |
| 治理 | /governance/rules CRUD、POST /{id}/execute、GET /results、/metadata、/lineage | 质量规则/结果/元数据/血缘 |
| 调度 | /scheduler/tasks CRUD、POST /{id}/trigger、GET /status | DolphinScheduler（未配置返回 50300） |
| ML 代理 | /ml/datasets**、/ml/features**、/ml/algorithms、/ml/training**、/ml/evaluation**、/ml/experiments**、/ml/models**、/ml/deployments**、/ml/inference** | 透传 ml-api/model-serving |
| AI 代理 | /ai/models**、/ai/embedding**、/ai/knowledge-bases**、/ai/documents**、/ai/rag**、/ai/agents**、/ai/ask-data、/ai/chat**、/ai/prompts**、/ai/logs** | 透传 ai-api |

## Python 服务直连端点

### ml-api（8002，前缀 /api/v1/ml）

- `/datasets` CRUD + upload/refresh/versions/preview/stats/split
- `/features` CRUD + fit/stats/versions
- `/algorithms`（?framework=sklearn|xgboost|pytorch|spark_ml）+ 详情
- `/training/tasks` CRUD + start/stop/logs/metrics/model（异步任务，状态机 PENDING/RUNNING/SUCCESS/FAILED/STOPPED）
- `/evaluation/classification|regression|clustering|model`
- `/experiments` CRUD + runs + terminate
- `/models` CRUD + versions + stage + registry 透传
- `/deployments` CRUD + start/stop/health
- `/health`、`/metrics`

### model-serving（8003）

- POST `/api/v1/ml/inference/predict`、`/inference/batch`
- GET `/api/v1/ml/models`（已加载）、`/inference/cache`、`/health`、`/metrics`

### ai-api（8001，前缀 /api/v1；响应 data 为 snake_case）

- `/models` CRUD + `/{id}/test` + `/{id}/chat`
- `/embedding/configs` CRUD + `/embed` + `/validate`
- `/knowledge-bases` CRUD
- `/documents` upload（multipart）/列表/详情/`/chunks`/`/reindex`/删除/`/status`
- `/rag/query`（Top-K/阈值/Rerank/多轮/引用来源/各阶段耗时）
- `/agents` CRUD + `/{code}/run` + `/{code}/confirm` + `/{code}/tools` + `/runs/{thread_id}/state`
- `/ask-data` POST + `/metadata` + `/history`（SQL AST 校验/只读/脱敏/审计）
- `/chat/sessions**、/messages**、/messages/{id}/feedback
- `/prompts` CRUD + `/templates`
- `/logs`、`/health`、`/metrics`

## 内部调用约定

Java → Python 透传 `Authorization`、`X-User-Id`、`X-Username`；上游统一 R 包络原样透传；
连接失败/超时统一返回 503 + code=50300，不伪造数据。
