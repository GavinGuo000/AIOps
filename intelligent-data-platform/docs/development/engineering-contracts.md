# IDAP 全仓工程契约（Single Source of Truth）

所有模块（Java / Python / TypeScript / SQL / Compose）必须遵守本契约。
与《代码生成.md》冲突时以本契约的细化约定为准；本契约未覆盖的以规范为准。
**代码不在开发机运行**：禁止安装依赖、构建镜像、启动服务；只允许静态语法检查。
代码注释统一使用中文。

## 1. 仓库根与目录归属

仓库根：`intelligent-data-platform/`。各域只写自己归属的目录，禁止跨域改文件。

| 目录 | 归属域 |
| --- | --- |
| 根文件、Makefile、.env.example、本契约 | 架构（已生成） |
| `backend/platform-common|auth|system|web-api`、`sql/postgres/00,01,02,05` | backend-core |
| `backend/platform-datasource|ingestion|streaming|lakehouse|batch|serving|governance|scheduler|ml|ai` | backend-business |
| `frontend/` 骨架+系统+Dashboard | frontend-core |
| `frontend/src/pages/{datasource,ingestion,streaming,lakehouse,batch,serving,governance}` 及对应 api/types | frontend-data |
| `frontend/src/pages/{ml,ai,knowledge,agent,monitoring}`、调度页 | frontend-ml-ai |
| `data-engineering/`、`sql/mysql`、`sql/doris`、`sql/iceberg` | data-engineering |
| `ml-platform/`、`services/ml-api`、`services/model-serving`、`sql/postgres/03_ml.sql` | ml |
| `ai-platform/`、`services/ai-api`、`sql/postgres/04_ai.sql` | ai |
| `infrastructure/`、`scripts/`、`tests/e2e`、`docs/deployment` | infra |

每个模块目录必须有 README.md（职责、启动方式、配置、API/测试说明）。

## 2. 固定版本矩阵（禁止 latest）

- Java 21；Spring Boot 3.2.5；MyBatis-Plus 3.5.5（`mybatis-plus-spring-boot3-starter`）；jjwt 0.12.5；springdoc-openapi 2.3.0；mysql-connector-j 8.3.0；postgresql 42.7.3；Iceberg 1.5.2（iceberg-core/data/parquet/aws-bundle）；kafka-clients 3.6.1；maven-shade 3.5.1。
- Flink 1.18.1；flink-sql-connector-kafka 3.1.0-1.18；flink-connector-jdbc 3.1.2-1.18；flink-sql-connector-mysql-cdc 3.0.1；iceberg-flink-runtime-1.18 1.5.2；flink-doris-connector-1.18 1.6.1（如不可用则用 JDBC/Stream Load 替代并注明）。
- Spark 3.5.1（Scala 2.12）；iceberg-spark-runtime-3.5_2.12 1.5.2；spark-sql-kafka-0-10_2.12 3.5.1；mysql-connector-j 8.3.0；Doris 写入用 Stream Load（HTTP）。
- Kafka 3.6.1（apache/kafka:3.6.1，KRaft 单节点）；Doris 2.1.3（selectdb/doris.fe-ubuntu:2.1.3 / be-ubuntu:2.1.3）；MinIO RELEASE.2024-05-01T01-11-10Z；Redis 7.2.4；PostgreSQL 镜像 `pgvector/pgvector:pg16`；MySQL 8.0.36；MLflow 2.11.3（ghcr.io/mlflow/mlflow:v2.11.3 或自建镜像）。
- Python 3.11；fastapi 0.110.0；uvicorn 0.29.0；pydantic 2.6.4；SQLAlchemy 2.0.29；psycopg2-binary 2.9.9；redis 5.0.3；httpx 0.27.0；pandas 2.2.1；numpy 1.26.4；scikit-learn 1.4.1.post1；xgboost 2.0.3；torch 2.2.1（CPU）；mlflow 2.11.3；pymilvus 2.4.0；pgvector 0.2.5；langchain 0.1.13；langchain-community 0.0.29；langgraph 0.0.30；sqlglot 23.0.0；pypdf 4.1.0；python-docx 1.1.0；python-multipart 0.0.9；boto3 1.34.69；prometheus-client 0.20.0；pytest 8.1.1。
- React 18.3.1；TypeScript 5.4.5；Vite 5.2.0；antd 5.16.0；@ant-design/icons 5.3.6；echarts 5.5.0；echarts-for-react 3.0.2；reactflow 11.11.3；@monaco-editor/react 4.6.0；zustand 4.5.2；axios 1.6.8；react-router-dom 6.22.3；vitest 1.4.0；@testing-library/react 14.2.2；jsdom 24.0.0。
- 监控：prom/prometheus v2.51.0；grafana/grafana 10.4.1；grafana/loki 2.9.6；grafana/promtail 2.9.6；postgres-exporter v0.15.0；redis-exporter v1.58.0；kafka-exporter 1.7.0。
- Ollama（可选）ollama/ollama:0.1.32；Milvus（可选 profile）milvusdb/milvus:v2.4.0。

## 3. 端口与网络

Compose 统一：project name `idap`；所有文件使用外部网络 `idap-net`（`make network` 创建）；
每个文件可独立 `up -d`，不得依赖其他文件的服务先启动（连接失败须重试/降级，不得崩溃退出）。

| 服务 | 容器内端口 | 宿主机映射 |
| --- | --- | --- |
| frontend(nginx) | 80 | 3000 |
| backend | 8080 | 8080 |
| ai-api | 8001 | 8001 |
| ml-api | 8002 | 8002 |
| model-serving | 8003 | 8003 |
| postgres | 5432 | 5432 |
| redis | 6379 | 6379 |
| minio | 9000/9001 | 9000/9001 |
| mysql | 3306 | 3306 |
| kafka | 9092(内部)/29092(外部) | 29092 |
| flink-jobmanager | 8081/6123 | 8081 |
| spark-master | 7077/6066/8080 | 7077/6066/8082 |
| doris-fe | 8030/9030 | 8030/9030 |
| doris-be | 8040/9050 | 8040 |
| mlflow | 5000 | 5000 |
| prometheus | 9090 | 9090 |
| grafana | 3000 | 3001 |
| loki | 3100 | 3100 |
| ollama(可选) | 11434 | 11434 |
| milvus(可选) | 19530 | 19530 |

Kafka 双监听：`PLAINTEXT://kafka:9092`（容器间）+ `EXTERNAL://localhost:29092`（宿主机）。
服务间一律使用服务名（postgres/redis/minio/kafka/mlflow/doris-fe/...）。

## 4. 环境变量

以根 `.env.example` 为准（已生成）。所有服务通过环境变量读取配置，提供 dev 默认值；
密钥（POSTGRES_PASSWORD、JWT_SECRET、OPENAI_COMPATIBLE_API_KEY、LANGFUSE_* 等）禁止硬编码真实值。
Spring 用 `${ENV:default}` 占位；Python 用 `app/core/config.py`（pydantic-settings 或 os.environ 封装）。

## 5. 统一响应与错误（Java 与 Python 一致）

```json
{ "code": 200, "message": "success", "data": {}, "timestamp": 1790000000000, "traceId": "..." }
```

- 前缀 `/api/v1/`。成功 code=200；业务错误 400xx；未认证 40100；无权限 40300；不存在 40400；服务未连接 50300；内部错误 50000。HTTP 状态码与 code 对应（200/400/401/403/404/503/500）。
- traceId：Java 用 MDC Filter（UUID，响应头 `X-Trace-Id`）；Python 用中间件生成并写入日志。
- 分页请求 `page`(从1)/`size`；分页响应 data=`{records:[], total, page, size}`。
- 异常必须打日志（含 traceId），禁止吞异常。

## 6. 认证与权限

- `POST /api/v1/auth/login` {username,password} → data={token,expiresIn,user:{id,username,nickname,roles[],permissions[]}}；`GET /api/v1/auth/me`；`POST /api/v1/auth/logout`。
- JWT HS256，密钥 `JWT_SECRET`，载荷 sub=userId、username、roles；有效期 `JWT_EXPIRE_MINUTES`。
- 默认账号 admin/admin123（BCrypt 存储）；登录失败计数存 Redis，`LOGIN_MAX_FAIL_COUNT` 次锁定 `LOGIN_LOCK_MINUTES` 分钟。
- RBAC：sys_user/sys_role/sys_permission/sys_user_role/sys_role_permission/sys_menu；接口权限用 `@PreAuthorize("hasAuthority('...')")`，权限编码形如 `system:user:list`、`de:datasource:edit`、`ml:training:create`、`ai:rag:query`。
- Java→Python 内部调用透传 `Authorization` 与 `X-User-Id`/`X-Username`；Python 侧用共享 JWT_SECRET 校验（内部依赖），并记录用户身份用于审计/脱敏。
- 前端：axios 拦截器注入 Bearer token，401 跳登录；路由守卫 + 按钮级权限组件 `<Auth code="...">`。

## 7. 数据库归属与公共字段

PostgreSQL 单实例多库：`idap`（平台）、`mlflow`（MLflow 自管，勿建表）、`iceberg_catalog`（Iceberg JdbcCatalog 自管）。
初始化脚本按文件名顺序执行（挂载到 /docker-entrypoint-initdb.d）：

| 文件 | 内容 | 归属 |
| --- | --- | --- |
| sql/postgres/00_databases.sql | 创建 mlflow、iceberg_catalog 库；idap 库启用 pgvector 扩展 | backend-core |
| sql/postgres/01_system.sql | sys_* 7 张表 DDL+注释+索引 | backend-core |
| sql/postgres/02_data_engineering.sql | de_* 表（含 de_lineage）DDL | backend-core |
| sql/postgres/03_ml.sql | ml_* 9 张表 DDL | ml |
| sql/postgres/04_ai.sql | ai_* 11 张表 DDL | ai |
| sql/postgres/05_seed.sql | admin/角色/权限/菜单/示例数据源等种子数据 | backend-core |

- 表所有权：sys_*、de_* 由 Java 读写；ml_* 由 ml-api 读写（Java ml 模块只代理）；ai_* 由 ai-api 读写（Java ai 模块只代理）。禁止跨域写表。
- 公共字段：`id BIGINT PK`（Java 用雪花/自增，Python 用 BIGSERIAL）、`create_time/update_time TIMESTAMPTZ`、`create_by/update_by VARCHAR(64)`、`deleted SMALLINT DEFAULT 0`（逻辑删除）。日志类表可不带 deleted，但需保留周期说明（默认 90 天，归档脚本见 scripts/migration）。
- 所有表：DDL+主键+索引+COMMENT ON+种子数据。MLflow 内部表不得手工复制。
- MySQL 业务源：`sql/mysql/01_shop.sql` 建 shop 库 orders/users/products 表（orders 字段按规范 13.1）+ 示例数据 + CDC 账号（REPLICATION SLAVE/CLIENT）。
- Doris：`sql/doris/01_ads.sql` 建 ads 库；Unique Key 模型表 `ads_order_detail`、`ads_product_sales`、`ads_order_daily`、`ads_sales_forecast`；创建只读账号 idap_reader。查询端口 9030，Stream Load 走 FE 8030。

## 8. Java 后端契约

- Maven 多模块：父 pom `com.idap:idap-backend:1.0.0`，模块见规范 7.1；`platform-web-api` 为唯一启动模块（聚合全部模块，主类 `com.idap.web.IdapApplication`，`@SpringBootApplication(scanBasePackages="com.idap")`、`@MapperScan("com.idap.**.mapper")`）。
- 包名 `com.idap.<module>`；分层 controller/service/mapper/entity/dto；MyBatis-Plus（@TableName、逻辑删除、公共字段 MetaObjectHandler 自动填充）。
- 统一响应 `com.idap.common.api.R<T>`、异常 `BizException`+`GlobalExceptionHandler`、traceId Filter 放 common。
- 安全：Spring Security + JWT Filter（auth 模块），白名单 /auth/login、/actuator/health、/swagger-ui/**、/v3/api-docs/**。
- 健康检查：actuator health（暴露 health,info,prometheus）；`/api/v1/dashboard/overview` 聚合真实统计，外部服务不可达时返回 `connected:false` 明确状态，禁止假数据。
- 外部集成方式：
  - Kafka：kafka-clients AdminClient（topic CRUD/partition/group/lag/消息抽样）。
  - Flink：REST API `http://flink-jobmanager:8081`（/jars/upload、/jars/{id}/run、/jobs/{id}/stop、/jobs/overview、/jobs/{id}/exceptions）。作业 jar 由 data-engineering 构建，挂载到 jobmanager `/opt/flink-jobs`，backend 通过共享卷 `flink-jobs` 读取 jar 上传。
  - Spark：Standalone REST `http://spark-master:6066/v1/submissions/create|status|kill`；jar 挂载 `/opt/spark-jobs`（共享卷 spark-jobs）。
  - Iceberg：iceberg-core JdbcCatalog（uri=jdbc:postgresql://postgres:5432/iceberg_catalog，warehouse=s3://warehouse/，s3.endpoint=MINIO_ENDPOINT，path-style=true）；元数据/快照/分区用 Iceberg API，数据预览用 iceberg-data+parquet 扫描（limit）。
  - Doris：MySQL 协议 JDBC（jdbc:mysql://doris-fe:9030，查询用只读账号）；Stream Load 用 HTTP PUT FE 8030（跟随 307 到 BE）。SQL 执行强制 SELECT 校验+LIMIT+超时。
  - DolphinScheduler：REST 客户端（DOLPHINSCHEDULER_BASE_URL 未配置时返回未连接状态）。
  - ML/AI：RestClient/WebClient 代理到 ML_API_BASE_URL / AI_API_BASE_URL / MODEL_SERVING_BASE_URL，透传认证头，超时与熔断降级（50300）。
- 每个业务模块提供 Controller+Service+Mapper+实体+DTO+单元测试（MockMvc/Mockito，不依赖外部服务）。

## 9. Java REST API 目录（前端与代理均按此实现）

- auth：POST /auth/login、POST /auth/logout、GET /auth/me
- system：/system/users（CRUD+PUT /{id}/password）、/system/roles（CRUD+PUT /{id}/permissions）、/system/permissions、/system/menus（tree）、/system/logs
- dashboard：GET /dashboard/overview
- datasource：/datasources CRUD、POST /datasources/{id}/test、GET /datasources/{id}/databases、GET /datasources/{id}/tables?database=、GET /datasources/{id}/columns?database=&table=
- ingestion：/ingestion/tasks CRUD、POST /{id}/start、POST /{id}/stop、GET /{id}/status、GET /{id}/logs
- kafka：/kafka/topics（GET/POST/DELETE）、GET /kafka/topics/{name}/partitions、GET /kafka/consumer-groups、GET /kafka/lag?topic=&group=、GET /kafka/messages?topic=&limit=
- streaming：/streaming/jobs CRUD、POST /{id}/submit、POST /{id}/stop、GET /{id}/status、GET /{id}/logs、GET /streaming/flink/overview
- lakehouse：/lakehouse/catalogs CRUD、GET /{catalogId}/databases、GET /{catalogId}/tables?database=、GET /lakehouse/tables/{id}（schema/partitions/snapshots）、POST /lakehouse/query、GET /lakehouse/tables/{id}/preview、POST /lakehouse/tables/{id}/maintenance
- batch：/batch/jobs CRUD、POST /{id}/submit、POST /{id}/stop、GET /{id}/status、GET /{id}/logs
- serving：GET /serving/doris/databases、GET /serving/doris/tables?database=、GET /serving/doris/table-schema?database=&table=、POST /serving/query {sql,database,limit,timeoutSeconds}、GET /serving/query-history、POST /serving/stream-load
- governance：/governance/rules CRUD、POST /governance/rules/{id}/execute、GET /governance/results、GET /governance/metadata、GET /governance/lineage?table=
- scheduler：/scheduler/tasks CRUD、POST /{id}/trigger、GET /scheduler/status
- ml（代理 ml-api/model-serving）：/ml/datasets**、/ml/features**、/ml/algorithms、/ml/training**、/ml/evaluation**、/ml/experiments**、/ml/models**、/ml/deployments**、/ml/inference**（→model-serving）
- ai（代理 ai-api）：/ai/models**、/ai/embedding**、/ai/knowledge-bases**、/ai/documents**、/ai/rag**、/ai/agents**、/ai/ask-data、/ai/chat**、/ai/prompts**、/ai/logs**

## 10. Python 服务契约

- 结构：`services/<svc>/app/{main.py,core/{config,security,response,logging}.py,api/v1/*.py,models/*.py,schemas/*.py,services/*.py}` + requirements.txt + Dockerfile + README + tests/。
- 统一响应用与 Java 相同的 R 包装（core/response.py）；健康检查 `GET /health`（返回 {status:"ok",service,version}）；Prometheus 指标 `GET /metrics`。
- ml-api(8002)：datasets CRUD/versions/preview/stats/split；features（sklearn Pipeline：缺失值/异常值/标准化/归一化/编码/选择/统计/版本）；algorithms 元数据列表；training 异步任务（BackgroundTasks/线程池，状态机 PENDING→RUNNING→SUCCESS/FAILED/STOPPED，日志与指标落 ml_training_run）；evaluation（分类/回归/聚类全套指标）；experiments（MLflow 封装）；models/registry（MLflow Model Registry）；deployments CRUD。训练入口调用 ml-platform 算法库。
- model-serving(8003)：POST /api/v1/ml/inference/predict {modelId|modelName+version,features[]}、POST /api/v1/ml/inference/batch、GET /api/v1/ml/models（已加载）、GET /health；模型从 MLflow/MinIO 加载并缓存；推理日志写 ml_inference_log；预测结果可写 Doris（Stream Load）。
- ai-api(8001)：models（供应商配置 CRUD+连通测试+chat）、embedding（单条/批量/维度校验/版本）、knowledge-bases CRUD、documents（上传 PDF/DOCX/TXT/MD→解析→切片→embedding→入库→索引状态）、rag/query（Query Rewrite→向量检索→关键词检索→混合→Rerank→Context→Prompt→LLM→答案+引用+耗时）、agents（Data/SQL/Knowledge/Report 四个 LangGraph Agent：State/Node/Edge/Tool 白名单/Checkpoint(MemorySaver)/ErrorHandler/执行日志/人工确认节点）、ask-data（智能问数：Doris 元数据→LLM 生成 SQL→sqlglot AST 校验只读+表/字段权限+LIMIT+超时→只读账号执行→脱敏→LLM 分析→返回表格+ECharts option）、chat sessions/messages、prompts CRUD、logs。
- 向量存储统一接口 `ai-platform/vectorstore/base.py`（create_collection/insert/delete/search/filter），实现 pgvector（默认）与 milvus，业务代码不得绑定具体实现。
- LLM 统一接口 `ai-platform/llm/base.py`，实现 ollama 与 openai_compatible；密钥从环境变量读取；无 GPU 不得依赖 vLLM。
- Langfuse 可选：未配置时降级为本地 ai_execution_log 记录。
- 算法库（ml-platform/algorithms）：sklearn 7 个、xgboost 2 个、pytorch 6 个（MLP/CNN/RNN/LSTM/GRU/Transformer）、spark-ml 5 个；每个算法含参数说明、输入/输出格式、train/evaluate 入口、pytest 测试。

## 11. 数据契约（电商订单示例）

- MySQL shop.orders：order_id BIGINT PK、user_id VARCHAR(64)、product_id BIGINT、amount DECIMAL(18,2)、status INT、create_time DATETIME、update_time DATETIME。
- Kafka Topic：ods.orders/ods.users/ods.products、dwd.order_detail/dwd.user_detail、dws.order_summary/dws.sales_summary。
- ODS 消息：Debezium JSON 信封 {before,after,op(c/u/d/r),source,ts_ms}；key=主键 JSON。
- DWD 事件：{order_id,user_id,product_id,amount,status,create_time,update_time,etl_time,op}；脏数据进 `dwd.order_detail_dirty`（Kafka topic + Iceberg 表），不得无条件丢弃。
- DWS：分钟窗口聚合 {window_start,window_end,product_id,user_id,order_count,total_amount,avg_amount}；Watermark 允许乱序 10s。
- Iceberg 分层 warehouse/{ods,dwd,dim,dws,ads}；Parquet+MinIO；JdbcCatalog(PostgreSQL)。DWD 表主键 upsert（equality delete）。
- Doris ADS：ads_order_detail（Unique Key order_id）、ads_product_sales（Unique Key product_id+stat_date）、ads_order_daily（Unique Key stat_date+product_id）、ads_sales_forecast（Unique Key product_id+forecast_date）。
- 质量规则类型：NOT_NULL/UNIQUE/GREATER_THAN/LESS_THAN/RANGE/REGEX/TIMELINESS；severity ERROR 阻断下游、WARN 记录告警。
- 血缘：de_lineage(source_type,source_name,target_type,target_name,job_name)，覆盖 MySQL→Kafka→Flink→Iceberg→Spark→Doris。

## 12. Compose / Dockerfile 规范

- 10 个文件按规范 11 章命名；每个文件顶部注释用途与启动命令；`networks: default: {name: idap-net, external: true}`；健康检查 healthcheck 必配；restart: unless-stopped；资源限制（mem_limit）合理设置。
- 应用镜像多阶段构建：backend（maven:3.9-eclipse-temurin-21 → eclipse-temurin:21-jre-jammy）；frontend（node:20-alpine → nginx:1.25-alpine，nginx.conf 反代 /api→backend:8080）；python（python:3.11-slim，非 root 用户）。
- Dockerfile 位置：backend/Dockerfile、frontend/Dockerfile、services/*/Dockerfile、data-engineering/streaming/flink-jobs/Dockerfile（构建 jar 并放入共享卷）、data-engineering/batch/spark/Dockerfile。
- Flink/Spark 作业 jar 通过命名卷 flink-jobs/spark-jobs 共享给 jobmanager/spark-master 与 backend（init 容器或 build 产物拷贝）。
- compose.infra.yml 挂载 sql/postgres→/docker-entrypoint-initdb.d、sql/mysql→/docker-entrypoint-initdb.d；MinIO 初始化桶用 mc init 容器。
- 监控：prometheus.yml 抓取 backend/ml-api/ai-api/model-serving/exporters；Grafana provisioning（datasources+8 个 dashboard JSON）；Loki+Promtail 收集容器日志。

## 13. 测试与验收

- Java：JUnit5+Mockito+MockMvc（不依赖外部服务）；Python：pytest（算法/特征/训练/推理/RAG/Agent/SQL 安全）；前端：vitest+testing-library（路由/表单/权限/错误态）。
- tests/e2e/run-e2e.sh：按规范 14.5 十步链路编排（在 Docker 宿主机执行）。
- 所有服务健康检查；所有 API 有文档（springdoc / FastAPI 自动文档 / docs/api）。
- 禁止虚假数据冒充真实业务结果；未接入的外部服务必须显式返回未连接状态。
