# model-serving（在线推理服务）

IDAP 模型推理服务：模型加载缓存（LRU）、单条/批量预测、预测结果 Doris 回写（可选、失败降级）、
推理日志落库（`ml_inference_log`，保留 90 天）。端口 **8003**。
模型元数据只读 `ml_model`/`ml_model_version`（ml-api 归属），推理加载委托
`ml_platform.inference.load_predictor`（本地 bundle / s3:// / models: / runs:）。

## 启动方式

```bash
cd services/model-serving
uvicorn app.main:app --host 0.0.0.0 --port 8003

# 镜像（构建上下文 = 仓库根 intelligent-data-platform/）
docker build -f services/model-serving/Dockerfile -t idap/model-serving:1.0.0 .
docker run -d --name model-serving --network idap-net -p 8003:8003 \
  -e POSTGRES_HOST=postgres -e POSTGRES_PASSWORD=... -e JWT_SECRET=... \
  -e MINIO_ENDPOINT=http://minio:9000 -e DORIS_FE_HOST=doris-fe \
  -v ml-models:/app/data/ml/models \
  idap/model-serving:1.0.0
```

模型产物需可访问：本地目录（与 ml-api 共享卷）或 MinIO（s3:// URI 自动下载缓存）。

## 配置（环境变量）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| MODEL_SERVING_HOST / MODEL_SERVING_PORT | 0.0.0.0 / 8003 | 监听地址 |
| DATABASE_URL / POSTGRES_* | 见根 .env.example | PostgreSQL |
| JWT_SECRET / JWT_EXPIRE_MINUTES | dev 占位 / 720 | 与 Java 共享 HS256 密钥 |
| ML_MODEL_CACHE_SIZE | 8 | LRU 模型缓存容量 |
| ML_MAX_BATCH_SIZE | 10000 | 批量推理单次最大样本数 |
| ML_MODEL_CACHE_DIR / ML_MODEL_LOCAL_DIR | ./data/ml/… | s3 下载缓存与本地模型目录 |
| DORIS_FE_HOST / DORIS_HTTP_PORT / DORIS_USER / DORIS_PASSWORD | doris-fe/8030/… | Stream Load 回写 |

## API 列表（统一响应 {code,message,data,timestamp,traceId}）

- POST `/api/v1/ml/inference/predict`：{modelId?|modelName?, modelVersion?, features:[…], writeToDoris?}
  → data={modelId,modelName,modelVersion,taskType,predictions,count,latencyMs,dorisWritten,dorisError?}
- POST `/api/v1/ml/inference/batch`：同上（request_type=BATCH，受 ML_MAX_BATCH_SIZE 限制）
- GET `/api/v1/ml/models`：已加载模型列表（分页包装）
- GET `/api/v1/ml/inference/cache`：LRU 缓存统计
- GET `/health`（免认证）、GET `/metrics`（Prometheus）、`/docs`（Swagger）

版本解析：modelVersion 缺省优先 PRODUCTION 阶段版本，否则最新版本；无产物路径 → 40400。
writeToDoris=true：记录需含 product_id/forecast_date，写入 ads.ads_sales_forecast
（forecast_amount=预测值）；Doris 不可达 → dorisWritten=false + dorisError，不阻断预测。
认证：`Authorization: Bearer <JWT>`（HS256 共享密钥；透传 X-User-Id/X-Username 用于审计）。

## 测试

```bash
cd services/model-serving && python -m pytest tests -q
```

测试真实训练 linear_regression bundle（y=3*x1+2*x2+1）→ 登记模型版本 → 预测断言数值接近真值；
覆盖批量、日志落库、Doris 失败降级、缺模型 40400、认证 40100。