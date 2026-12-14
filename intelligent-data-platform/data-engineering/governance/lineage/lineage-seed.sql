-- ============================================================
-- IDAP 数据血缘种子（契约 §11/§12.4）
-- 写入 PG idap 库 de_lineage（表结构见 sql/postgres/02_data_engineering.sql）
-- 执行：psql -h postgres -U idap -d idap -f lineage-seed.sql
-- 幂等：INSERT ... SELECT ... WHERE NOT EXISTS，按
--       (source_type, source_name, target_type, target_name, job_name) 判重，
--       重复执行不产生重复边。
-- 覆盖链路：MySQL → Kafka(CDC) → Flink → Iceberg/Doris → Spark → Doris，
--           含脏数据双通道与特征 → ML 推理回写。
-- 说明：ods.* Iceberg 归档表与 dim.* 维表当前为预留（无作业写入），不登记血缘；
--       PARQUET 为特征文件输出类型（de_lineage.source/target_type 为 VARCHAR，
--       在 MYSQL/KAFKA/ICEBERG/DORIS 之外扩展）。
-- ID 采用固定字面量（91000000000000000xx 段），避免与后端雪花 ID 冲突。
-- ============================================================

-- ------------------------------------------------------------
-- 1. CDC 采集：MySQL shop → Kafka ods.*（单作业 STATEMENT SET）
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000001, 'MYSQL', 'shop.orders', 'KAFKA', 'ods.orders', 'mysql-cdc-shop-to-kafka', 'CDC', 'Flink CDC 全量+增量采集订单'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='MYSQL' AND source_name='shop.orders' AND target_type='KAFKA' AND target_name='ods.orders' AND job_name='mysql-cdc-shop-to-kafka' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000002, 'MYSQL', 'shop.users', 'KAFKA', 'ods.users', 'mysql-cdc-shop-to-kafka', 'CDC', 'Flink CDC 全量+增量采集用户'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='MYSQL' AND source_name='shop.users' AND target_type='KAFKA' AND target_name='ods.users' AND job_name='mysql-cdc-shop-to-kafka' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000003, 'MYSQL', 'shop.products', 'KAFKA', 'ods.products', 'mysql-cdc-shop-to-kafka', 'CDC', 'Flink CDC 全量+增量采集商品'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='MYSQL' AND source_name='shop.products' AND target_type='KAFKA' AND target_name='ods.products' AND job_name='mysql-cdc-shop-to-kafka' AND deleted=0);

-- ------------------------------------------------------------
-- 2. ODS → DWD：OdsToDwdJob（正常 upsert + 发布；脏数据双通道）
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000004, 'KAFKA', 'ods.orders', 'ICEBERG', 'dwd.order_detail', 'OdsToDwdJob', 'FLINK', '解析清洗后主键 upsert 入湖'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='ods.orders' AND target_type='ICEBERG' AND target_name='dwd.order_detail' AND job_name='OdsToDwdJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000005, 'KAFKA', 'ods.orders', 'KAFKA', 'dwd.order_detail', 'OdsToDwdJob', 'FLINK', '清洗后 DWD 事件发布（含 op=d）'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='ods.orders' AND target_type='KAFKA' AND target_name='dwd.order_detail' AND job_name='OdsToDwdJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000006, 'KAFKA', 'ods.orders', 'KAFKA', 'dwd.order_detail_dirty', 'OdsToDwdJob', 'FLINK', '脏数据侧输出 Kafka 通道（留存可回放）'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='ods.orders' AND target_type='KAFKA' AND target_name='dwd.order_detail_dirty' AND job_name='OdsToDwdJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000007, 'KAFKA', 'ods.orders', 'ICEBERG', 'dwd.order_detail_dirty', 'OdsToDwdJob', 'FLINK', '脏数据 Iceberg 通道（原始报文+错误原因）'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='ods.orders' AND target_type='ICEBERG' AND target_name='dwd.order_detail_dirty' AND job_name='OdsToDwdJob' AND deleted=0);

-- ------------------------------------------------------------
-- 3. DWD → DWS/Doris：DwdToDwsJob（分钟窗口聚合）
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000008, 'KAFKA', 'dwd.order_detail', 'KAFKA', 'dws.sales_summary', 'DwdToDwsJob', 'FLINK', '1分钟滚动窗口商品+用户销售汇总'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='dwd.order_detail' AND target_type='KAFKA' AND target_name='dws.sales_summary' AND job_name='DwdToDwsJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000009, 'KAFKA', 'dwd.order_detail', 'KAFKA', 'dws.order_summary', 'DwdToDwsJob', 'FLINK', '用户日累计订单汇总发布'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='dwd.order_detail' AND target_type='KAFKA' AND target_name='dws.order_summary' AND job_name='DwdToDwsJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000010, 'KAFKA', 'dwd.order_detail', 'DORIS', 'ads.ads_product_sales', 'DwdToDwsJob', 'FLINK', '分钟结果按日累计 JDBC upsert'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='dwd.order_detail' AND target_type='DORIS' AND target_name='ads.ads_product_sales' AND job_name='DwdToDwsJob' AND deleted=0);

-- ------------------------------------------------------------
-- 4. 质量检查：QualityCheckJob（异常 → 脏数据双通道）
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000011, 'KAFKA', 'dwd.order_detail', 'KAFKA', 'dwd.order_detail_dirty', 'QualityCheckJob', 'FLINK', '质量异常记录 Kafka 脏数据通道'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='dwd.order_detail' AND target_type='KAFKA' AND target_name='dwd.order_detail_dirty' AND job_name='QualityCheckJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000012, 'KAFKA', 'dwd.order_detail', 'ICEBERG', 'dwd.order_detail_dirty', 'QualityCheckJob', 'FLINK', '质量异常记录 Iceberg 脏数据通道'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='KAFKA' AND source_name='dwd.order_detail' AND target_type='ICEBERG' AND target_name='dwd.order_detail_dirty' AND job_name='QualityCheckJob' AND deleted=0);

-- ------------------------------------------------------------
-- 5. 离线汇总：OrderDailySummaryJob（Iceberg → Iceberg → Doris）
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000013, 'ICEBERG', 'dwd.order_detail', 'ICEBERG', 'dws.order_daily', 'OrderDailySummaryJob', 'SPARK', '按日+商品汇总 overwritePartitions'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='dwd.order_detail' AND target_type='ICEBERG' AND target_name='dws.order_daily' AND job_name='OrderDailySummaryJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000014, 'ICEBERG', 'dws.order_daily', 'DORIS', 'ads.ads_order_daily', 'OrderDailySummaryJob', 'STREAM_LOAD', '日汇总 Stream Load 幂等覆盖'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='dws.order_daily' AND target_type='DORIS' AND target_name='ads.ads_order_daily' AND job_name='OrderDailySummaryJob' AND deleted=0);

-- ------------------------------------------------------------
-- 6. 特征工程：SalesFeatureJob（Iceberg + Parquet → ML）
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000015, 'ICEBERG', 'dwd.order_detail', 'ICEBERG', 'ads.sales_features', 'SalesFeatureJob', 'SPARK', 'lag/rolling/日历特征（防标签泄漏）'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='dwd.order_detail' AND target_type='ICEBERG' AND target_name='ads.sales_features' AND job_name='SalesFeatureJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000016, 'ICEBERG', 'ads.sales_features', 'PARQUET', 's3a://warehouse/features/sales_features', 'SalesFeatureJob', 'SPARK', '训练特征 Parquet 输出（ml-platform 读取）'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='ads.sales_features' AND target_type='PARQUET' AND target_name='s3a://warehouse/features/sales_features' AND job_name='SalesFeatureJob' AND deleted=0);

-- ------------------------------------------------------------
-- 7. 历史补数：HistoryBackfillJob（范围内重算 + 回填）
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000017, 'ICEBERG', 'dwd.order_detail', 'ICEBERG', 'dws.order_daily', 'HistoryBackfillJob', 'SPARK', '指定日期范围汇总重算'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='dwd.order_detail' AND target_type='ICEBERG' AND target_name='dws.order_daily' AND job_name='HistoryBackfillJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000018, 'ICEBERG', 'dws.order_daily', 'DORIS', 'ads.ads_order_daily', 'HistoryBackfillJob', 'STREAM_LOAD', '范围内日汇总回填'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='dws.order_daily' AND target_type='DORIS' AND target_name='ads.ads_order_daily' AND job_name='HistoryBackfillJob' AND deleted=0);

INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000019, 'ICEBERG', 'dwd.order_detail', 'DORIS', 'ads.ads_order_detail', 'HistoryBackfillJob', 'STREAM_LOAD', '范围内订单明细回填（op=d 除外）'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='dwd.order_detail' AND target_type='DORIS' AND target_name='ads.ads_order_detail' AND job_name='HistoryBackfillJob' AND deleted=0);

-- ------------------------------------------------------------
-- 8. 通用同步：DorisSyncJob
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000020, 'ICEBERG', 'dwd.order_detail', 'DORIS', 'ads.ads_order_detail', 'DorisSyncJob', 'STREAM_LOAD', '通用 Iceberg→Doris 同步（默认表对）'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='dwd.order_detail' AND target_type='DORIS' AND target_name='ads.ads_order_detail' AND job_name='DorisSyncJob' AND deleted=0);

-- ------------------------------------------------------------
-- 9. ML 推理回写：model-serving 读取特征 → 预测结果写 Doris
-- ------------------------------------------------------------
INSERT INTO de_lineage (id, source_type, source_name, target_type, target_name, job_name, job_type, description)
SELECT 9100000000000000021, 'ICEBERG', 'ads.sales_features', 'DORIS', 'ads.ads_sales_forecast', 'model-serving-sales-forecast', 'STREAM_LOAD', 'ml 模型推理结果 Stream Load 回写'
WHERE NOT EXISTS (SELECT 1 FROM de_lineage WHERE source_type='ICEBERG' AND source_name='ads.sales_features' AND target_type='DORIS' AND target_name='ads.ads_sales_forecast' AND job_name='model-serving-sales-forecast' AND deleted=0);