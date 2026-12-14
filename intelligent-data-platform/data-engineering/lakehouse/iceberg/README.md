# lakehouse/iceberg — 分层与表清单

建表 DDL 统一位于 `sql/iceberg/`（Flink SQL，JdbcCatalog），本目录只做说明。

## 分层
```
s3://warehouse/
├── ods/   贴源归档：orders / users / products（append，保留 op/ts_ms）
├── dwd/   明细：order_detail（主键 upsert，equality delete）
│          order_detail_dirty（脏数据 append 留存）/ user_detail（预留）
├── dim/   维度：product / user（主键 upsert）
├── dws/   汇总：order_daily（按 stat_date 分区，Spark overwritePartitions 幂等）
└── ads/   应用：sales_features（销售额预测特征，按 stat_date 分区）
```

## 表与读写方
| 表 | 主键/分区 | 写入 | 读取 |
| --- | --- | --- | --- |
| dwd.order_detail | PK order_id（upsert，不分区） | OdsToDwdJob / flink-sql 01 | Spark 汇总/特征、质量执行器、后端预览 |
| dwd.order_detail_dirty | append | OdsToDwdJob / QualityCheckJob | 治理排查、回放 |
| dws.order_daily | PK(stat_date,product_id)，分区 stat_date | OrderDailySummaryJob / HistoryBackfillJob | DorisSyncJob、后端查询 |
| ads.sales_features | PK(stat_date,product_id)，分区 stat_date | SalesFeatureJob | ml-platform 训练（另输出 Parquet） |

## 历史版本查询（Time Travel）
```sql
-- Spark SQL
SELECT * FROM iceberg.dwd.order_detail VERSION AS OF 123456789;
SELECT * FROM iceberg.dwd.order_detail TIMESTAMP AS OF '2026-12-14 00:00:00';
SELECT * FROM iceberg.dwd.order_detail.snapshots;   -- 快照清单
SELECT * FROM iceberg.dwd.order_detail.files;       -- 数据文件
SELECT * FROM iceberg.dwd.order_detail.partitions;  -- 分区（分区表）
```

## 维护
见 `../maintenance/`（rewrite_data_files / expire_snapshots / remove_orphan_files）。
