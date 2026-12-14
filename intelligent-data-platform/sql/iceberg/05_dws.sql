-- ============================================================
-- DWS 汇总层（Iceberg 1.5.2，Flink SQL DDL）
-- dws.order_daily：Spark OrderDailySummaryJob / HistoryBackfillJob 写入，
--   按 stat_date identity 分区，Spark 使用 overwritePartitions 动态分区覆盖，
--   保证历史补数/重算幂等。
-- 执行：sql-client -i 01_catalog.sql -f 05_dws.sql
-- ============================================================

USE CATALOG iceberg_catalog;

-- 订单日汇总（按日 + 商品）
CREATE TABLE IF NOT EXISTS dws.order_daily (
    stat_date    DATE          NOT NULL COMMENT '统计日期（分区字段）',
    product_id   BIGINT        NOT NULL COMMENT '商品ID',
    order_count  BIGINT        COMMENT '订单数',
    total_amount DECIMAL(18,2) COMMENT '销售总额',
    avg_amount   DECIMAL(18,2) COMMENT '平均订单金额',
    user_count   BIGINT        COMMENT '下单用户数（去重）',
    update_time  TIMESTAMP(3)  COMMENT '最近更新时间',
    PRIMARY KEY (stat_date, product_id) NOT ENFORCED
) PARTITIONED BY (stat_date)
WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet'
);
