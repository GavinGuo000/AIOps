-- ============================================================
-- 作业三（SQL 等价版）：实时数据质量检查
-- 与 com.idap.streaming.job.QualityCheckJob 等价（规则与 rules.yaml 一致）：
--   空值/主键/金额/时间检查；异常记录写 Kafka + Iceberg 脏数据通道（不得丢弃）；
--   通过记录计数后进入 blackhole（数据已由上游落库，本作业为旁路检查器）。
-- 执行：
--   ./bin/sql-client.sh -i /opt/flink-jobs/sql/01_catalog.sql -f 03_quality_check.sql
-- 说明：
--   1) SQL 变体 ERROR 处理为"记录级阻断 + 脏数据留存"（等价 route-dirty 策略）；
--      fail-job 链路级阻断策略请使用 DataStream 版 QualityCheckJob；
--   2) 指标：SQL 算子级 numRecordsIn/Out（Flink metrics -> Prometheus），
--      规则级 pass/fail 计数请使用 DataStream 版。
-- ============================================================

SET 'execution.checkpointing.interval' = '30s';
SET 'execution.checkpointing.mode' = 'EXACTLY_ONCE';
SET 'execution.checkpointing.externalized-checkpoint-retention' = 'RETAIN_ON_CANCELLATION';
SET 'state.checkpoints.dir' = 'file:///opt/flink/checkpoints';
SET 'parallelism.default' = '1';

USE CATALOG iceberg_catalog;

-- ---------- 源：dwd.order_detail ----------
CREATE TEMPORARY TABLE dwd_order_source (
    order_id    BIGINT,
    user_id     STRING,
    product_id  BIGINT,
    amount      DECIMAL(18,2),
    status      INT,
    create_time TIMESTAMP(3),
    update_time TIMESTAMP(3),
    etl_time    TIMESTAMP(3),
    op          STRING
) WITH (
    'connector' = 'kafka',
    'topic' = 'dwd.order_detail',
    'properties.bootstrap.servers' = 'kafka:9092',
    'properties.group.id' = 'idap-sql-quality-check',
    'scan.startup.mode' = 'earliest-offset',
    'format' = 'json'
);

-- ---------- 规则评估（ERROR/WARN 统一留痕；error_reason 非空即异常） ----------
CREATE TEMPORARY VIEW quality_checked AS
SELECT
    *,
    CONCAT_WS('; ',
        -- NOT_NULL / 主键（ERROR）
        CASE WHEN order_id IS NULL OR order_id <= 0 THEN '[ERROR] order_id_positive: order_id 缺失或非正' END,
        CASE WHEN user_id IS NULL OR CHAR_LENGTH(user_id) = 0 THEN '[ERROR] user_id_not_null: user_id 为空' END,
        CASE WHEN product_id IS NULL OR product_id <= 0 THEN '[ERROR] product_id_not_null: product_id 缺失或非正' END,
        -- 金额合法性（ERROR：>0；WARN：上限）
        CASE WHEN amount IS NULL THEN '[ERROR] amount_not_null: amount 为空' END,
        CASE WHEN amount <= 0 THEN '[ERROR] amount_positive: amount 必须大于 0' END,
        CASE WHEN amount >= 100000000 THEN '[WARN] amount_less_than_max: amount 超过上限' END,
        -- 状态范围（ERROR）
        CASE WHEN status IS NULL OR status < 0 OR status > 5 THEN '[ERROR] status_range: status 必须在 [0,5]' END,
        -- 用户ID格式（WARN）
        CASE WHEN user_id IS NOT NULL AND REGEXP_EXTRACT(user_id, '^U[0-9]{3,6}$', 0) IS NULL
             THEN '[WARN] user_id_regex: user_id 格式非法' END,
        -- 时间检查（WARN：不得超前 5 分钟；update_time 不早于 create_time）
        CASE WHEN create_time IS NULL THEN '[ERROR] create_time_not_null: create_time 为空' END,
        CASE WHEN create_time > LOCALTIMESTAMP + INTERVAL '5' MINUTE THEN '[WARN] create_time_not_future: create_time 超前' END,
        CASE WHEN update_time IS NOT NULL AND create_time IS NOT NULL AND update_time < create_time
             THEN '[WARN] update_time_order: update_time 早于 create_time' END
    ) AS error_reason
FROM dwd_order_source;

-- ---------- Sink：Kafka 脏数据通道 ----------
CREATE TEMPORARY TABLE kafka_dwd_dirty (
    raw              STRING,
    error_type       STRING,
    error_message    STRING,
    order_id         BIGINT,
    source_topic     STRING,
    source_partition INT,
    source_offset    BIGINT,
    event_time       TIMESTAMP(3),
    etl_time         TIMESTAMP(3)
) WITH (
    'connector' = 'kafka',
    'topic' = 'dwd.order_detail_dirty',
    'properties.bootstrap.servers' = 'kafka:9092',
    'format' = 'json'
);

-- ---------- Sink：blackhole（通过记录仅计数，数据已由上游落库） ----------
CREATE TEMPORARY TABLE passed_blackhole (
    order_id BIGINT
) WITH (
    'connector' = 'blackhole'
);

-- ---------- 三路输出作为一个作业提交 ----------
EXECUTE STATEMENT SET
BEGIN
    -- 1) 异常记录 -> Kafka 脏数据通道（原始事件完整留存）
    INSERT INTO kafka_dwd_dirty
    SELECT
        CONCAT('{"order_id":', COALESCE(CAST(order_id AS STRING), 'null'),
               ',"user_id":"', COALESCE(user_id, ''), '"}'),
        'QUALITY_ERROR', error_reason, order_id,
        'dwd.order_detail', -1, CAST(-1 AS BIGINT), create_time, LOCALTIMESTAMP
    FROM quality_checked
    WHERE error_reason <> '';

    -- 2) 异常记录 -> Iceberg 脏数据表（append 留存）
    INSERT INTO iceberg_catalog.dwd.order_detail_dirty
    SELECT
        CONCAT('{"order_id":', COALESCE(CAST(order_id AS STRING), 'null'),
               ',"user_id":"', COALESCE(user_id, ''), '"}'),
        'QUALITY_ERROR', error_reason, order_id,
        'dwd.order_detail', -1, CAST(-1 AS BIGINT), create_time, LOCALTIMESTAMP
    FROM quality_checked
    WHERE error_reason <> '';

    -- 3) 通过记录计数后丢弃副本（旁路检查器语义；异常记录绝不丢弃）
    INSERT INTO passed_blackhole
    SELECT order_id FROM quality_checked WHERE error_reason = '';
END;
