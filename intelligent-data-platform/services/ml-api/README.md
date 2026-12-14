# ml-api（MLOps 域 REST 服务）

IDAP 机器学习平台 API：数据集、特征工程、算法中心、统一训练、评估、实验追踪（MLflow）、
模型与版本、模型部署。端口 **8002**，统一前缀 `/api/v1/ml`。
业务逻辑委托 `ml-platform` 算法库（真实训练/评估/推理，禁止假结果）；
`ml_*` 九张表由本服务读写（Java platform-ml 仅代理）。

## 启动方式

```bash
# 开发（仓库根，需先安装依赖；开发机禁止安装时仅做静态检查）
cd services/ml-api
uvicorn app.main:app --host 0.0.0.0 --port 8002

# 镜像（构建上下文 = 仓库根 intelligent-data-platform/）
docker build -f services/ml-api/Dockerfile -t idap/ml-api:1.0.0 .
docker run -d --name ml-api --network idap-net -p 8002:8002 \
  -e POSTGRES_HOST=postgres -e POSTGRES_PASSWORD=... -e JWT_SECRET=... \
  -e MLFLOW_TRACKING_URI=http://mlflow:5000 -e MINIO_ENDPOINT=http://minio:9000 \
  idap/ml-api:1.0.0
```

## 配置（环境变量，dev 默认值见 app/core/config.py）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| ML_API_HOST / ML_API_PORT | 0.0.0.0 / 8002 | 监听地址 |
| DATABASE_URL | 无（按 POSTGRES_* 组装） | 整体覆盖连接串 |
| POSTGRES_HOST/PORT/USER/PASSWORD/DB | postgres/5432/idap/…/idap | PostgreSQL |
| JWT_SECRET / JWT_EXPIRE_MINUTES | dev 占位 / 720 | 与 Java 共享 HS256 密钥 |
| MODEL_SERVING_BASE_URL | http://model-serving:8003 | 部署启动健康探测 |
| ML_UPLOAD_DIR / ML_FEATURE_DIR | ./data/ml/uploads / features | 上传与特征产物目录 |
| ML_MODEL_LOCAL_DIR / ML_TRAINING_WORKERS | ./data/ml/models / 2 | 模型目录与训练线程池 |
| MLFLOW_TRACKING_URI / MINIO_ENDPOINT / DORIS_FE_HOST 等 | 见根 .env.example | 外部依赖（不可达时降级/50300） |

## API 列表（统一响应 {code,message,data,timestamp,traceId}）

- 数据集 `/datasets`：GET 列表（page/size/name/sourceType）、POST 创建、POST `/upload`（multipart）、
  GET/PUT/DELETE `/{id}`、POST `/{id}/upload`、POST `/{id}/refresh`、GET `/{id}/versions`、
  GET `/{id}/preview?limit=&offset=&version=`、GET `/{id}/stats`、POST `/{id}/split`
- 特征 `/features`：CRUD、POST `/{id}/fit`、GET `/{id}/stats`、GET `/{id}/versions`
- 算法 `/algorithms`：GET 列表（?framework=sklearn|xgboost|pytorch|spark-ml）、GET `/{name}`
- 训练 `/training/tasks`：CRUD（对外 taskId=UUID）、POST `/{taskId}/start`、POST `/{taskId}/stop`、
  GET `/{taskId}/logs`、GET `/{taskId}/metrics`、GET `/{taskId}/model`
- 评估 `/evaluation`：POST `/classification`、`/regression`、`/clustering`、`/model`
- 实验 `/experiments`：GET 列表、POST 创建、GET/DELETE `/{expId}`、GET `/{expId}/runs`、
  GET `/runs/{runId}`、POST `/runs/{runId}/terminate?status=`
- 模型 `/models`：CRUD、GET/POST `/{id}/versions`、GET `/versions/{versionId}`、
  PUT `/versions/{versionId}/stage`、GET `/registry/list`、GET `/registry/{name}/versions`、
  PUT `/registry/{name}/versions/{version}/stage`
- 部署 `/deployments`：CRUD、POST `/{id}/start`、POST `/{id}/stop`、GET `/{id}/health`
- 运维：GET `/health`（免认证）、GET `/metrics`（Prometheus）、`/docs`（Swagger）

认证：`Authorization: Bearer <JWT>`（HS256，共享 JWT_SECRET；内部调用透传 X-User-Id/X-Username）。
训练状态机：PENDING→RUNNING→SUCCESS/FAILED/STOPPED；FAILED/STOPPED 可重启（attempt 递增）。
训练执行选项 registerModelName/uploadMinio/experimentName 存于 parameters JSON 保留键（执行时剥离）。
部署为元数据记录 + model-serving 健康探测（非进程编排）；start 不可达 → FAILED + 50300。

## 测试

```bash
cd services/ml-api && python -m pytest tests -q
```

测试用 sqlite 内存库 + 临时目录 + file 版 MLflow，真实训练 linear_regression 并轮询状态；
不依赖 PostgreSQL/MinIO/Doris（不可达路径验证降级与错误码）。