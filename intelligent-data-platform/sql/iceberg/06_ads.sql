-- ============================================================
-- ADS 应用层（Iceberg 1.5.2，Flink SQL DDL）
-- ads.sales_features：Spark SalesFeatureJob 生成的销售额预测特征表，
--   按 stat_date identity 分区，overwritePartitions 幂等重算；
--   同一份特征另输出 Parquet 供 ml-platform 训练读取。
-- 执行：sql-client -i 01_catalog.sql -f 06_ads.sql
-- ============================================================

USE CATALOG iceberg_catalog;

-- 销售额预测特征（特征全部来自历史数据，避免标签泄漏：
-- rolling 窗口为 [-7,-1]/[-30,-1]，不含当日；target_amount 为当日销售额标签）
CREATE TABLE IF NOT EXISTS ads.sales_features (
    stat_date              DATE          NOT NULL COMMENT '特征日期（分区字段）',
    product_id             BIGINT        NOT NULL COMMENT '商品ID',
    lag_1d_amount          DECIMAL(18,2) COMMENT '前1日销售额',
    lag_7d_amount          DECIMAL(18,2) COMMENT '前7日销售额',
    rolling_7d_amount      DECIMAL(18,2) COMMENT '近7日销售额合计（不含当日）',
    rolling_7d_order_count BIGINT        COMMENT '近7日订单数（不含当日）',
    rolling_7d_avg_amount  DECIMAL(18,2) COMMENT '近7日日均销售额（不含当日）',
    rolling_30d_amount     DECIMAL(18,2) COMMENT '近30日销售额合计（不含当日）',
    rolling_30d_order_count BIGINT       COMMENT '近30日订单数（不含当日）',
    day_of_week            INT           COMMENT '星期几（1=周一 ... 7=周日）',
    day_of_month           INT           COMMENT '当月第几天',
    is_weekend             INT           COMMENT '是否周末（1/0）',
    target_amount          DECIMAL(18,2) COMMENT '标签：当日销售额',
    update_time            TIMESTAMP(3)  COMMENT '特征生成时间',
    PRIMARY KEY (stat_date, product_id) NOT ENFORCED
) PARTITIONED BY (stat_date)
WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet'
);
