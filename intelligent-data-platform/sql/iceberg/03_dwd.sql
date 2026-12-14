-- ============================================================
-- DWD 明细层（Iceberg 1.5.2，Flink SQL DDL）
-- dwd.order_detail：主键 upsert（format-version=2 + equality delete，
--   Flink 写入需 write.upsert.enabled=true，按 order_id 做 equality delete）。
--   说明：upsert 表不做分区，避免"分区字段必须包含在 equality fields"的约束，
--   示例数据量下无性能问题；大规模场景可改为 days(create_time) 分区并把
--   分区字段纳入主键。
-- dwd.order_detail_dirty：脏数据表（append-only），与 Kafka topic
--   dwd.order_detail_dirty 双通道留存，脏数据不得无条件丢弃。
-- 执行：sql-client -i 01_catalog.sql -f 03_dwd.sql
-- ============================================================

USE CATALOG iceberg_catalog;

-- 订单明细（主键 upsert）
CREATE TABLE IF NOT EXISTS dwd.order_detail (
    order_id    BIGINT        NOT NULL COMMENT '订单ID（主键）',
    user_id     STRING        COMMENT '用户ID',
    product_id  BIGINT        COMMENT '商品ID',
    amount      DECIMAL(18,2) COMMENT '订单金额',
    status      INT           COMMENT '订单状态：0待支付 1已支付 2已发货 3已完成 4已取消 5已退款',
    create_time TIMESTAMP(3)  COMMENT '下单时间',
    update_time TIMESTAMP(3)  COMMENT '更新时间',
    etl_time    TIMESTAMP(3)  COMMENT 'ETL 处理时间',
    op          STRING        COMMENT '最近一次 CDC 操作类型：c/u/d/r',
    PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet',
    'write.upsert.enabled' = 'true'
);

-- 订单脏数据表（解析失败/校验不通过的原始报文 + 错误原因）
CREATE TABLE IF NOT EXISTS dwd.order_detail_dirty (
    raw             STRING       COMMENT '原始 Kafka 消息报文',
    error_type      STRING       COMMENT '错误类型：PARSE_ERROR/VALIDATION_ERROR/QUALITY_ERROR',
    error_message   STRING       COMMENT '错误详情（命中规则与原因）',
    order_id        BIGINT       COMMENT '订单ID（可解析时填写，否则为空）',
    source_topic    STRING       COMMENT '来源 Kafka topic',
    source_partition INT         COMMENT '来源分区',
    source_offset   BIGINT       COMMENT '来源 offset',
    event_time      TIMESTAMP(3) COMMENT '事件时间（可解析时填写）',
    etl_time        TIMESTAMP(3) COMMENT '记录时间'
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet'
);

-- 用户明细（主键 upsert，预留：ods.users 清洗链路扩展时使用）
CREATE TABLE IF NOT EXISTS dwd.user_detail (
    user_id       STRING       NOT NULL COMMENT '用户ID（主键）',
    user_name     STRING       COMMENT '用户昵称',
    phone         STRING       COMMENT '手机号（脱敏后）',
    email         STRING       COMMENT '邮箱（脱敏后）',
    register_time TIMESTAMP(3) COMMENT '注册时间',
    status        INT          COMMENT '状态',
    etl_time      TIMESTAMP(3) COMMENT 'ETL 处理时间',
    op            STRING       COMMENT '最近一次 CDC 操作类型',
    PRIMARY KEY (user_id) NOT ENFORCED
) WITH (
    'format-version' = '2',
    'write.format.default' = 'parquet',
    'write.upsert.enabled' = 'true'
);
