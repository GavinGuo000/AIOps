# governance/lineage — 数据血缘

## 职责
维护 `de_lineage` 血缘边（source→target + 产生作业），支撑后端 /governance/lineage?table=
与前端血缘图（契约 §11）。种子文件覆盖数据工程全链路：

```
MySQL shop.{orders,users,products}
  └─(CDC: mysql-cdc-shop-to-kafka)→ Kafka ods.*
       └─(FLINK: OdsToDwdJob)→ Iceberg dwd.order_detail + Kafka dwd.order_detail
       │                     └→ 脏数据双通道 Kafka/Iceberg dwd.order_detail_dirty
       └─(FLINK: DwdToDwsJob)→ Kafka dws.sales_summary / dws.order_summary
       │                     └→ Doris ads.ads_product_sales（按日累计 upsert）
       └─(FLINK: QualityCheckJob)→ 脏数据双通道
Iceberg dwd.order_detail
  └─(SPARK: OrderDailySummaryJob)→ Iceberg dws.order_daily ─(STREAM_LOAD)→ Doris ads.ads_order_daily
  └─(SPARK: SalesFeatureJob)→ Iceberg ads.sales_features + Parquet（ml-platform 训练）
  └─(SPARK: HistoryBackfillJob / STREAM_LOAD: DorisSyncJob)→ Doris ads_order_daily / ads_order_detail
Iceberg ads.sales_features ─(ml model-serving 推理, STREAM_LOAD)→ Doris ads.ads_sales_forecast
```

## 使用
```bash
# 初始化/增量补齐血缘（幂等，可重复执行）
psql -h postgres -U idap -d idap -f lineage-seed.sql
```
后续血缘由后端作业登记/SQL 解析维护（de_lineage 由 Java 读写）；
新增作业时按相同 INSERT ... WHERE NOT EXISTS 模式追加。

## 约定
- 判重键：(source_type, source_name, target_type, target_name, job_name)，deleted=0。
- ID 固定字面量段 91000000000000000xx，避免与后端雪花 ID 冲突。
- job_type：CDC / FLINK / SPARK / STREAM_LOAD（与 de_lineage 注释一致）。
- `PARQUET` 为特征文件输出扩展类型（字段为 VARCHAR(32)，注释枚举之外）。
- ods.* Iceberg 归档表与 dim.* 维表当前为预留（无作业写入），不登记血缘。