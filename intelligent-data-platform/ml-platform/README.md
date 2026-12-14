# ml-platform（IDAP MLOps 算法与训练库）

导入名 `ml_platform`（目录名含连字符，`pyproject.toml` 做了包名映射，
`algorithms/spark-ml` → `ml_platform.algorithms.spark_ml`）。

## 职责

- 数据集：CSV/Parquet/Iceberg/Doris 加载、预览、统计、train/val/test 划分（规范 5.1）
- 特征工程：Scikit-learn Pipeline（缺失值/异常值/标准化/归一化/编码/选择）、统计、版本保存（规范 5.2）
- 算法中心：sklearn 7 个 + xgboost 2 个 + pytorch 6 个 + spark-ml 5 个，统一接口
  `get_params_spec/train/evaluate/predict/save/load`（规范 5.3）
- 统一训练器：数据→特征→训练→评估→MLflow→MinIO/本地 全链路，支持停止事件（规范 5.4/13.3）
- 评估：分类/回归/聚类全套指标（规范 5.5）
- 实验与注册：MLflow Tracking / Model Registry 封装（规范 5.6）
- 推理：统一模型加载（bundle/s3/models:/runs:/joblib/pt）与 model-serving HTTP 客户端
- 监控：推理日志统计、PSI/KS 漂移检测
- 示例：`examples/sales_forecast.py` 商品销售额预测端到端链路（规范 13.3，五级降级标注）

## 安装与运行（在容器/部署环境执行，开发机禁止安装依赖）

```bash
pip install ./ml-platform                # 基础依赖（版本见 engineering-contracts.md §2）
pip install "./ml-platform[spark]"       # 可选：PySpark 3.5.1（Spark MLlib/Iceberg/Doris JDBC）
# Linux CPU 版 torch：
pip install torch==2.2.1 --index-url https://download.pytorch.org/whl/cpu
```

免安装使用（测试/脚本）：参考 `tests/conftest.py` 的 `bootstrap_ml_platform()`，
通过 `importlib` 将本目录注册为 `ml_platform` 包。

## 配置（全部来自环境变量，见根 .env.example）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| MLFLOW_TRACKING_URI | file:./mlruns | MLflow Tracking（未配置时本地文件存储，真实记录） |
| MLFLOW_ARTIFACT_ROOT / MLFLOW_S3_ENDPOINT_URL | s3://mlflow-artifacts/ / http://minio:9000 | Artifact 存储 |
| MINIO_ENDPOINT / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY | http://minio:9000 | 对象存储（密钥禁止硬编码真实值） |
| ML_MODEL_BUCKET / ML_MODEL_LOCAL_DIR / ML_MODEL_CACHE_DIR | mlflow-artifacts / ./data/ml/models / ./data/ml/model-cache | 模型桶/本地目录/下载缓存 |
| SPARK_MASTER_URL | local[*] | Spark master（集群 spark://spark-master:7077） |
| ICEBERG_CATALOG_URI / ICEBERG_WAREHOUSE / ICEBERG_CATALOG_NAME | jdbc:postgresql://postgres:5432/iceberg_catalog / s3://warehouse/ / idap | Iceberg JdbcCatalog |
| DORIS_FE_HOST / DORIS_HTTP_PORT / DORIS_QUERY_PORT | doris-fe / 8030 / 9030 | Doris Stream Load（HTTP）与 JDBC 查询 |
| MODEL_SERVING_BASE_URL | http://model-serving:8003 | 推理服务客户端 |

外部服务（Spark/Iceberg/Doris/MLflow/MinIO）不可用时抛 `ServiceUnavailableError`，
由调用方显式降级并标注，禁止假结果。

## 快速上手

```python
from ml_platform.training import TrainConfig, UnifiedTrainer

result = UnifiedTrainer().run(TrainConfig(
    algorithm="xgb_regressor",
    dataset_source={"source_type": "PARQUET", "source_config": {"path": "sales_features.parquet"}},
    target_column="total_amount",
    parameters={"n_estimators": 120, "max_depth": 4},
    feature_pipeline={"steps": [{"type": "imputer", "strategy": "median"}, {"type": "scaler"}]},
    register_model_name="sales_forecast_xgboost",
))
print(result.status, result.metrics, result.model_path)

from ml_platform.inference import load_predictor
predictor = load_predictor(result.local_path)
print(predictor.predict_records([{"product_id": 2001, "dayofweek": 3, ...}]))
```

销售额预测完整示例：

```bash
python -m ml_platform.examples.sales_forecast --days 7 --no-doris --no-minio
```

## 测试（安装依赖后）

```bash
cd ml-platform && python -m pytest
```

- 每个算法均有小数据真实训练/评估/保存加载断言（非 mock 结果）；
- Spark 测试 `importorskip("pyspark")`，会话创建失败（无 Java）自动 skip；
- 训练/实验测试使用临时 MLflow file store 与临时模型目录，不依赖外部服务。