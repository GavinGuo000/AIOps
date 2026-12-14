-- ============================================================
-- IDAP Doris ADS 服务层（Doris 2.1.3）
-- 执行方式：mysql -h doris-fe -P 9030 -u root < 01_ads.sql
-- 全部采用 Unique Key 模型（merge-on-write），支持幂等 upsert：
--   ads_order_detail   Unique Key(order_id)
--   ads_product_sales  Unique Key(product_id, stat_date)
--   ads_order_daily    Unique Key(stat_date, product_id)
--   ads_sales_forecast Unique Key(product_id, forecast_date)
-- 查询端口 9030（MySQL 协议）；Stream Load 走 FE 8030（307 重定向到 BE）
-- 单 BE 部署，副本数 1；密码为 dev 默认值（与 .env.example 一致）
-- ============================================================

CREATE DATABASE IF NOT EXISTS ads;

-- ------------------------------------------------------------
-- 订单明细（由 OdsToDwdJob / DorisSyncJob 幂等写入）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ads.ads_order_detail (
    order_id    BIGINT        NOT NULL COMMENT '订单ID',
    user_id     VARCHAR(64)   NULL     COMMENT '用户ID',
    product_id  BIGINT        NULL     COMMENT '商品ID',
    amount      DECIMAL(18,2) NULL     COMMENT '订单金额',
    status      INT           NULL     COMMENT '订单状态：0待支付 1已支付 2已发货 3已完成 4已取消 5已退款',
    create_time DATETIME      NULL     COMMENT '下单时间',
    update_time DATETIME      NULL     COMMENT '更新时间',
    etl_time    DATETIME      NULL     COMMENT 'ETL 处理时间'
) ENGINE=OLAP
UNIQUE KEY(order_id)
COMMENT '订单明细 ADS（Unique Key 幂等 upsert）'
DISTRIBUTED BY HASH(order_id) BUCKETS 8
PROPERTIES (
    "replication_allocation" = "tag.location.default: 1",
    "enable_unique_key_merge_on_write" = "true"
);

-- ------------------------------------------------------------
-- 商品销售汇总（DwdToDwsJob 分钟窗口 -> 按日累计 upsert；
-- 键为 product_id + stat_date，同一商品同一天重复写入为覆盖更新）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ads.ads_product_sales (
    product_id   BIGINT        NOT NULL COMMENT '商品ID',
    stat_date    DATE          NOT NULL COMMENT '统计日期',
    order_count  BIGINT        NULL     COMMENT '订单数（当日累计）',
    total_amount DECIMAL(18,2) NULL     COMMENT '销售总额（当日累计）',
    avg_amount   DECIMAL(18,2) NULL     COMMENT '平均订单金额',
    update_time  DATETIME      NULL     COMMENT '最近更新时间'
) ENGINE=OLAP
UNIQUE KEY(product_id, stat_date)
COMMENT '商品销售汇总 ADS（按日累计，Unique Key 幂等 upsert）'
DISTRIBUTED BY HASH(product_id) BUCKETS 8
PROPERTIES (
    "replication_allocation" = "tag.location.default: 1",
    "enable_unique_key_merge_on_write" = "true"
);

-- ------------------------------------------------------------
-- 订单日汇总（Spark OrderDailySummaryJob / HistoryBackfillJob 写入）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ads.ads_order_daily (
    stat_date    DATE          NOT NULL COMMENT '统计日期',
    product_id   BIGINT        NOT NULL COMMENT '商品ID',
    order_count  BIGINT        NULL     COMMENT '订单数',
    total_amount DECIMAL(18,2) NULL     COMMENT '销售总额',
    avg_amount   DECIMAL(18,2) NULL     COMMENT '平均订单金额',
    user_count   BIGINT        NULL     COMMENT '下单用户数（去重）',
    update_time  DATETIME      NULL     COMMENT '最近更新时间'
) ENGINE=OLAP
UNIQUE KEY(stat_date, product_id)
COMMENT '订单日汇总 ADS（Spark 离线汇总，Unique Key 幂等 upsert）'
DISTRIBUTED BY HASH(product_id) BUCKETS 8
PROPERTIES (
    "replication_allocation" = "tag.location.default: 1",
    "enable_unique_key_merge_on_write" = "true"
);

-- ------------------------------------------------------------
-- 销售额预测结果（ml model-serving 推理后 Stream Load 写入）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ads.ads_sales_forecast (
    product_id       BIGINT        NOT NULL COMMENT '商品ID',
    forecast_date    DATE          NOT NULL COMMENT '预测日期',
    predicted_amount DECIMAL(18,2) NULL     COMMENT '预测销售额',
    model_name       VARCHAR(128)  NULL     COMMENT '模型名称',
    model_version    VARCHAR(64)   NULL     COMMENT '模型版本',
    forecast_time    DATETIME      NULL     COMMENT '预测执行时间'
) ENGINE=OLAP
UNIQUE KEY(product_id, forecast_date)
COMMENT '销售额预测 ADS（模型推理结果，Unique Key 幂等 upsert）'
DISTRIBUTED BY HASH(product_id) BUCKETS 8
PROPERTIES (
    "replication_allocation" = "tag.location.default: 1",
    "enable_unique_key_merge_on_write" = "true"
);

-- ------------------------------------------------------------
-- 只读账号（后端 serving 查询 / AI 智能问数使用，仅 SELECT 权限）
-- ------------------------------------------------------------
CREATE USER 'idap_reader'@'%' IDENTIFIED BY 'reader_dev_pwd';
GRANT SELECT_PRIV ON ads.* TO 'idap_reader'@'%';
