# IDAP MLOps 架构（mlops）

依据规范第五/十三章与契约 §10；代码位于 `ml-platform/`（算法库）、
`services/ml-api/`、`services/model-serving/`，编排见 `compose.ml.yml`。

## 1. 组件与数据流

```
 数据集管理                 特征工程                  训练
┌─────────────┐   ┌──────────────────┐   ┌───────────────────────────┐
│ ml-api      │   │ ml-api features  │   │ ml-api training（异步）     │
│ /datasets   │──▶│ sklearn Pipeline │──▶│ 状态机 PENDING→RUNNING→    │
│ CSV/Parquet │   │ 缺失/异常/标准化/ │   │ SUCCESS/FAILED/STOPPED     │
│ /ICEBERG/   │   │ 归一/编码/选择/   │   │ 调用 ml-platform/algorithms│
│ Doris 来源  │   │ 统计/版本         │   │ sklearn×7 xgboost×2        │
└─────────────┘   └──────────────────┘   │ pytorch×6 spark-ml×5       │
                                          └──────────┬────────────────┘
                                                     ▼
                       MLflow 2.11.3（Tracking + Model Registry, :5000）
                       元数据 → PostgreSQL mlflow 库（自管，勿建表）
                       产物   → MinIO s3://mlflow-artifacts/
                                                     │
 评估/实验                    模型注册                 ▼
┌──────────────┐   ┌──────────────────┐   ┌───────────────────────────┐
│ ml-api       │   │ ml-api models/   │   │ model-serving（:8003）      │
│ /evaluation  │──▶│ registry（MLflow │──▶│ 从 MLflow/MinIO 加载+缓存   │
│ 分类/回归/   │   │ Registry 封装）   │   │ /inference/predict|batch   │
│ 聚类全套指标 │   └──────────────────┘   │ 推理日志 ml_inference_log   │
└──────────────┘                           │ 预测结果 Stream Load→Doris │
                                           └───────────────────────────┘
```

## 2. 业务案例：商品销售额预测（规范 13.3）

1. Spark `SalesFeatureJob` 产出特征（lag/rolling/日历，防标签泄漏）→
   `s3a://warehouse/features/sales_features`；
2. ml-api 创建数据集（PARQUET 来源）→ `xgb_regressor` 训练
   （n_estimators/max_depth/learning_rate 等参数见 ml-platform 算法目录）；
3. MLflow 记录参数/指标（rmse/mae/r2）/模型 artifact，注册模型名（如 sales-forecast）；
4. model-serving 加载预测，结果写 Doris `ads_sales_forecast`
   （血缘边 `model-serving-sales-forecast`）；
5. 前端 /ml 页面经 backend platform-ml 代理查看实验、指标对比、部署与推理。

## 3. 边界与约定

- `ml_*` 9 张表仅 ml-api 读写（Java ml 模块只代理，契约 §7）；
- Java→Python 透传 JWT 与用户身份（审计），Python 共享 JWT_SECRET 校验；
- 统一响应 R 包装 + `/health` + `/metrics`（idap_http_* 指标，Grafana“模型服务”面板）；
- 训练为后台任务（线程池），日志/指标落 `ml_training_run`，可停止；
- 模型文件/数据集持久化在命名卷（ml-api-data/model-serving-data）与 MinIO。

## 4. 运维

- 启动：`make ml-up`；健康：`bash scripts/health/check-all.sh`；
- 归档：`ml_inference_log` 90 天（`scripts/migration/archive-logs.sql`）；
- 验证：`tests/e2e/steps/07-ml-training-predict.sh`、`08-mlflow-record.sh`。
