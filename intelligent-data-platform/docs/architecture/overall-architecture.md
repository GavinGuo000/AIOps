# IDAP 总体架构（overall-architecture）

依据《代码生成.md》第二/三章与 `docs/development/engineering-contracts.md`。

## 1. 分层架构

```
┌────────────────────────────────────────────────────────────────────────────┐
│  统一门户  React 18 + antd 5（frontend，nginx:80 → 宿主机 3000）             │
│  Dashboard / 数据工程 / MLOps / LLMOps / 系统管理 / 监控                    │
└──────────────────────────────┬─────────────────────────────────────────────┘
                               │ /api/v1（JWT，契约 §5/§6）
┌──────────────────────────────▼─────────────────────────────────────────────┐
│  Java 统一管理后端  Spring Boot 3.2.5（backend，8080）                       │
│  auth/system/datasource/ingestion/streaming/lakehouse/batch/serving/        │
│  governance/scheduler + ml/ai 代理模块（platform-common 统一响应/traceId）    │
└───┬──────────┬──────────┬───────────┬───────────┬──────────────┬───────────┘
    │ AdminClient│ REST 8081│ REST 6066 │ Iceberg API │ MySQL协议9030│ RestClient
┌───▼───┐  ┌───▼────┐  ┌───▼────┐  ┌───▼─────┐  ┌───▼─────┐  ┌──▼──────────────┐
│ Kafka │  │ Flink  │  │ Spark  │  │PostgreSQL│ │ Doris   │  │ Python 服务      │
│ 3.6.1 │  │ 1.18.1 │  │ 3.5.1  │  │ pgvector │ │ 2.1.3   │  │ ml-api 8002     │
│ KRaft │  │ JM/TM/ │  │ Master/│  │ pg16     │ │ FE/BE   │  │ ai-api  8001    │
│       │  │ SQLGW  │  │ Worker │  │          │ │         │  │ model-serving   │
└───▲───┘  └───▲────┘  └───▲────┘  └──────────┘  └─────────┘  │ 8003, mlflow    │
    │          │           │                                   └──┬──────────────┘
┌───┴──────────┴───────────┴──────────────────────────────────────┴───────────┐
│  存储与基础设施：MinIO（warehouse/mlflow-artifacts/knowledge） Redis 7.2      │
│  MySQL 8.0.36（业务源 shop）  MLflow 2.11.3  Ollama/Milvus（可选 profile）   │
└─────────────────────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────────────────────┐
│  可观测：Prometheus v2.51.0 + Grafana 10.4.1（8 Dashboard）+ Loki/Promtail   │
│  exporters：postgres/redis/kafka；Langfuse（可选，未配置降级本地日志）        │
└─────────────────────────────────────────────────────────────────────────────┘
```

## 2. 核心数据流（电商订单案例，规范 13）

```
MySQL shop ──Flink CDC──▶ Kafka ods.* ──OdsToDwdJob──▶ Iceberg dwd + Kafka dwd.*
    │                                                        │
    │                                          DwdToDwsJob（分钟窗口）
    │                                                        ▼
    │                                    Kafka dws.* + Doris ads_product_sales
    │                                                        │
    └─────────────────────── Spark 作业（日汇总/特征/补数）───┤
                                     ▼                       ▼
                          Iceberg dws/ads ──Stream Load──▶ Doris ADS ──▶ 查询服务/BI/AI 问数
                                                            ▲
              ml-api 训练 ──▶ MLflow/MinIO ──▶ model-serving 推理 ┘（预测结果回写 ads_sales_forecast）
```

## 3. 模块与部署单元

| 部署单元 | 代码位置 | Compose 文件 | 端口（宿主机） |
| --- | --- | --- | --- |
| frontend | `frontend/` | compose.frontend.yml | 3000 |
| backend | `backend/`（14 个 Maven 模块） | compose.backend.yml | 8080 |
| ml-api / model-serving | `services/ml-api`、`services/model-serving` + `ml-platform/` | compose.ml.yml | 8002 / 8003 |
| ai-api | `services/ai-api` + `ai-platform/` | compose.ai.yml | 8001 |
| mlflow | 官方镜像 | compose.ml.yml | 5000 |
| 数据工程作业 | `data-engineering/`（jar 经命名卷分发） | compose.flink/spark.yml | 8081/8082/8083 |
| 存储 | `sql/` DDL + MinIO/PG/MySQL/Doris | compose.infra/doris/kafka.yml | 见契约 §3 |
| 监控 | `infrastructure/monitoring/` | compose.monitoring.yml | 9090/3001/3100 |

## 4. 关键设计约定（契约摘要）

- **统一响应/错误**：`{code,message,data,timestamp,traceId}`，Java 与 Python 一致；
  未接入外部服务显式返回未连接状态（50300），禁止假数据。
- **认证**：JWT HS256 共享密钥；Java→Python 透传 Authorization/X-User-Id；RBAC 权限编码。
- **数据库归属**：sys_*/de_* 由 Java；ml_* 由 ml-api；ai_* 由 ai-api；MLflow/Iceberg 库自管。
- **交付语义**：Kafka 事务 + checkpoint + 幂等写（Iceberg upsert / Doris Unique Key）= 最终精确一次。
- **部署**：project=idap、外部网络 idap-net、10 个 compose 文件独立启动、版本固定。

## 5. 延伸阅读

- 数据工程细节：`docs/architecture/data-engineering.md`
- MLOps：`docs/architecture/mlops.md`
- LLMOps：`docs/architecture/llmops.md`
- 部署操作：`docs/deployment/ubuntu-vm-deploy.md`、`infrastructure/compose/README.md`
