# lakehouse — Iceberg 湖仓管理

## 职责
IDAP 湖仓层（Iceberg 1.5.2 + MinIO + PostgreSQL JdbcCatalog）的配置说明与表维护。

```
lakehouse/
├── catalog/      Catalog 配置说明（Flink / Spark / Java 后端共用同一 Catalog）
├── iceberg/      分层与表清单说明（建表 DDL 在 sql/iceberg/）
└── maintenance/  表维护：小文件合并 / 快照过期 / 孤儿文件清理（Spark SQL CALL + 运行器）
```

## 快速开始
```bash
# 1) 建表（sql-client，见 sql/iceberg/README.md）
# 2) 表维护（Docker 宿主机 / spark 容器内）
bash maintenance/run-maintenance.sh                       # 默认全部核心表
TABLES="dwd.order_detail" RETENTION_DAYS=7 bash maintenance/run-maintenance.sh
```

## 关联模块
- 建表 DDL：`sql/iceberg/`
- 实时写入：`streaming/flink-jobs`（OdsToDwdJob upsert）
- 离线写入：`batch/spark`（OrderDailySummaryJob / SalesFeatureJob / HistoryBackfillJob）
- 平台管理 API：backend lakehouse 模块（catalog/表/快照/预览/维护触发）
