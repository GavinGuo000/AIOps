# IDAP 数据工程架构（data-engineering）

依据规范第四/十三章与契约 §11；代码位于 `data-engineering/`，
运行时组件由 `infrastructure/compose/compose.{kafka,flink,spark,doris}.yml` 编排。

## 1. 分层与链路

```
                    ┌─────────────── Flink CDC（SQL Gateway 提交） ───────────────┐
 MySQL shop ────────│  01_mysql_cdc_to_kafka.sql：全量 initial + 增量 binlog       │
 (binlog ROW)       │  Kafka sink 事务 exactly-once                               │
                    └──────────────┬──────────────────────────────────────────────┘
                                   ▼
              Kafka ODS：ods.orders / ods.users / ods.products
              （Debezium 信封 {before,after,op,source,ts_ms}，key=主键 JSON）
                                   ▼
                    OdsToDwdJob（DataStream，checkpoint 60s）
              解析/清洗/类型转换 ── 正常：Iceberg dwd.order_detail 主键 upsert
                                   （equality delete）+ Kafka dwd.order_detail
              脏数据双通道：Kafka + Iceberg dwd.order_detail_dirty（不得丢弃）
                                   ▼
                    DwdToDwsJob：event-time + Watermark（乱序 10s）
              1 分钟滚动窗口聚合 → Kafka dws.sales_summary / dws.order_summary
                                   → Doris ads_product_sales（JDBC 按日累计 upsert）
                    QualityCheckJob：7 类规则，ERROR route-dirty/fail-job
                                   ▼
              Spark 作业（idap-spark-jobs fat-jar，共享卷 /opt/spark-jobs）
              OrderDailySummaryJob：dwd → Iceberg dws.order_daily → Doris ads_order_daily
              SalesFeatureJob：lag/rolling/日历特征 → ads.sales_features + Parquet(s3a)
              HistoryBackfillJob / DorisSyncJob / SparkSqlRunnerJob（维护 SQL）
                                   ▼
              Doris ADS（Unique Key merge-on-write，Stream Load 幂等）
              ads_order_detail / ads_product_sales / ads_order_daily / ads_sales_forecast
```

## 2. 存储与元数据

| 组件 | 配置 | 说明 |
| --- | --- | --- |
| Iceberg 1.5.2 | JdbcCatalog → PG `iceberg_catalog` 库；warehouse=s3://warehouse/（MinIO，path-style） | 分层 ods/dwd/dim/dws/ads（sql/iceberg） |
| Kafka 3.6.1 | KRaft 单节点，双监听 kafka:9092 / localhost:29092 | topic 初始化 `data-engineering/ingestion/kafka/init-topics.sh` |
| Doris 2.1.3 | FE 8030/9030 + BE 8040/9050 | 查询只读账号 idap_reader；Stream Load 走 FE 307→BE |
| Flink 1.18.1 | JM/TM/SQL Gateway；连接器 jar 见 `infrastructure/docker/flink/Dockerfile` | 作业 jar 经命名卷 flink-jobs 共享 |
| Spark 3.5.1 | bitnami 派生镜像（+hadoop-aws）；spark-defaults.conf 配 Iceberg/S3A | REST 6066 提交，UI 8082 |

## 3. 数据契约要点（§11）

- DWD 事件：`{order_id,user_id,product_id,amount,status,create_time,update_time,etl_time,op}`；
- DWS 分钟窗口：`{window_start,window_end,product_id,user_id,order_count,total_amount,avg_amount}`；
- 质量规则：NOT_NULL/UNIQUE/GREATER_THAN/LESS_THAN/RANGE/REGEX/TIMELINESS；
- 血缘：`de_lineage(source_type,source_name,target_type,target_name,job_name)`，
  种子见 `data-engineering/governance/lineage/lineage-seed.sql`（21 条边，make init 写入）。

## 4. 一致性语义

端到端最终精确一次 = Kafka 事务（CDC）+ Flink checkpoint（EXACTLY_ONCE，60s）
+ 幂等落库（Iceberg equality upsert、Doris Unique Key 覆盖、Stream Load label 唯一）。
故障恢复可能少量重发，由幂等写吸收；脏数据全量留存可回放。

## 5. 提交入口

- 平台 UI：backend streaming/batch/ingestion 模块（REST 代理，jar 从共享卷上传）；
- 命令行：见 `data-engineering/streaming/flink-jobs/README.md`、
  `data-engineering/batch/spark/README.md`、`tests/e2e/README.md`（链路启动顺序）。
