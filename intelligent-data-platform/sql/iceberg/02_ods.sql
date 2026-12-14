-- ============================================================
-- ODS 贴源层（Iceberg 1.5.2，Flink SQL DDL）
-- 与 Kafka ods.* 对应的湖内归档表（append-only，保留原始变更语义）
-- 执行：sql-client -i 01_catalog.sql -f 02_ods.sql
-- ============================================================

USE CATALOG iceberg_catalog;

-- 订单贴源表：保留 CDC 操作类型与源端时间戳
CREATE TABLE IF NOT EXISTS ods.orders (
    order_id    BIGINT        COMMENT '订单ID',
    user_id     STRING        COMMENT '用户ID',
    product_id  BIGINT        COMMENT '商品ID',
    amount      DECIMAL(18,2) COMMENT '订单金额',
    status      INT           COMMENT '订单状态',
    create_time TIMESTAMP(3)  COMMENT '下单时间',
    update_time TIMESTAMP(3)  COMMENT '更新时间',
    op          STRING        COMMENT 'CDC 操作类型：c/u/d/r',
    ts_ms       BIGINT        COMMENT '源端变更时间戳（毫秒，可空）',
    etl_time    TIMESTAMP(3)  COMMENT '入湖时间'
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet'
);

-- 用户贴源表
CREATE TABLE IF NOT EXISTS ods.users (
    user_id       STRING       COMMENT '用户ID',
    user_name     STRING       COMMENT '用户昵称',
    phone         STRING       COMMENT '手机号',
    email         STRING       COMMENT '邮箱',
    register_time TIMESTAMP(3) COMMENT '注册时间',
    status        INT          COMMENT '状态',
    op            STRING       COMMENT 'CDC 操作类型：c/u/d/r',
    ts_ms         BIGINT       COMMENT '源端变更时间戳（毫秒，可空）',
    etl_time      TIMESTAMP(3) COMMENT '入湖时间'
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet'
);

-- 商品贴源表
CREATE TABLE IF NOT EXISTS ods.products (
    product_id   BIGINT        COMMENT '商品ID',
    product_name STRING        COMMENT '商品名称',
    category     STRING        COMMENT '商品类目',
    price        DECIMAL(18,2) COMMENT '商品单价',
    stock        INT           COMMENT '库存数量',
    create_time  TIMESTAMP(3)  COMMENT '创建时间',
    update_time  TIMESTAMP(3)  COMMENT '更新时间',
    op           STRING        COMMENT 'CDC 操作类型：c/u/d/r',
    ts_ms        BIGINT        COMMENT '源端变更时间戳（毫秒，可空）',
    etl_time     TIMESTAMP(3)  COMMENT '入湖时间'
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet'
);
