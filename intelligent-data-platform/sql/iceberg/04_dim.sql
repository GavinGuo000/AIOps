-- ============================================================
-- DIM 维度层（Iceberg 1.5.2，Flink SQL DDL）
-- 维表由 ods/dwd 层加工而来（主键 upsert），供 Spark/查询关联使用
-- 执行：sql-client -i 01_catalog.sql -f 04_dim.sql
-- ============================================================

USE CATALOG iceberg_catalog;

-- 商品维表
CREATE TABLE IF NOT EXISTS dim.product (
    product_id   BIGINT        NOT NULL COMMENT '商品ID（主键）',
    product_name STRING        COMMENT '商品名称',
    category     STRING        COMMENT '商品类目',
    price        DECIMAL(18,2) COMMENT '商品单价',
    stock        INT           COMMENT '库存数量',
    create_time  TIMESTAMP(3)  COMMENT '创建时间',
    update_time  TIMESTAMP(3)  COMMENT '更新时间',
    etl_time     TIMESTAMP(3)  COMMENT 'ETL 处理时间',
    PRIMARY KEY (product_id) NOT ENFORCED
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet',
    'write.upsert.enabled' = 'true'
);

-- 用户维表
CREATE TABLE IF NOT EXISTS dim.user (
    user_id       STRING       NOT NULL COMMENT '用户ID（主键）',
    user_name     STRING       COMMENT '用户昵称',
    register_time TIMESTAMP(3) COMMENT '注册时间',
    status        INT          COMMENT '状态',
    etl_time      TIMESTAMP(3) COMMENT 'ETL 处理时间',
    PRIMARY KEY (user_id) NOT ENFORCED
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet',
    'write.upsert.enabled' = 'true'
);
