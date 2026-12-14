-- ============================================================
-- 作业一（SQL 等价版）：ODS -> DWD
-- 与 com.idap.streaming.job.OdsToDwdJob 等价：
--   解析 Debezium JSON（c/u/d/r）-> 清洗校验 ->
--   正常数据 upsert 写 Iceberg dwd.order_detail + 发布 Kafka dwd.order_detail；
--   脏数据写 Kafka dwd.order_detail_dirty + Iceberg dwd.order_detail_dirty。
-- 执行（flink-jobmanager 容器内，01_catalog.sql 作为初始化脚本）：
--   ./bin/sql-client.sh -i /opt/flink-jobs/sql/01_catalog.sql -f 01_ods_to_dwd.sql
-- 说明：
--   1) 源用 raw 格式读原始报文，JSON_VALUE 显式解析，op 成为真实列；
--   2) Iceberg 物理删除：按 order_id 去重（LAST_VALUE）形成 changelog，
--      op=d 时 WHERE 过滤触发回撤（-D），upsert sink 生成 equality delete；
--   3) SQL 变体无法获取 Kafka partition/offset，脏数据位点填 -1（DataStream 版精确）。
-- ============================================================

SET 'execution.checkpointing.interval' = '30s';
SET 'execution.checkpointing.mode' = 'EXACTLY_ONCE';
SET 'execution.checkpointing.externalized-checkpoint-retention' = 'RETAIN_ON_CANCELLATION';
SET 'state.checkpoints.dir' = 'file:///opt/flink/checkpoints';
SET 'table.exec.state.ttl' = '86400000';
SET 'parallelism.default' = '1';

USE CATALOG iceberg_catalog;

-- ---------- 源：ods.orders 原始报文 ----------
CREATE TEMPORARY TABLE ods_orders_raw (
    payload STRING
) WITH (
    'connector' = 'kafka',
    'topic' = 'ods.orders',
    'properties.bootstrap.servers' = 'kafka:9092',
    'properties.group.id' = 'idap-sql-ods-to-dwd',
    'scan.startup.mode' = 'earliest-offset',
    'format' = 'raw'
);

-- ---------- 解析 + 清洗校验（DELETE 取 before，其余取 after） ----------
CREATE TEMPORARY VIEW orders_parsed AS
SELECT
    payload,
    JSON_VALUE(payload, '$.op') AS op,
    COALESCE(CAST(JSON_VALUE(payload, '$.after.order_id') AS BIGINT),
             CAST(JSON_VALUE(payload, '$.before.order_id') AS BIGINT)) AS order_id,
    COALESCE(JSON_VALUE(payload, '$.after.user_id'),
             JSON_VALUE(payload, '$.before.user_id')) AS user_id,
    COALESCE(CAST(JSON_VALUE(payload, '$.after.product_id') AS BIGINT),
             CAST(JSON_VALUE(payload, '$.before.product_id') AS BIGINT)) AS product_id,
    CAST(COALESCE(JSON_VALUE(payload, '$.after.amount'),
                  JSON_VALUE(payload, '$.before.amount')) AS DECIMAL(18,2)) AS amount,
    CAST(COALESCE(JSON_VALUE(payload, '$.after.status'),
                  JSON_VALUE(payload, '$.before.status')) AS INT) AS status,
    CAST(REPLACE(COALESCE(JSON_VALUE(payload, '$.after.create_time'),
                          JSON_VALUE(payload, '$.before.create_time')), 'T', ' ') AS TIMESTAMP(3)) AS create_time,
    CAST(REPLACE(COALESCE(JSON_VALUE(payload, '$.after.update_time'),
                          JSON_VALUE(payload, '$.before.update_time'),
                          JSON_VALUE(payload, '$.after.create_time'),
                          JSON_VALUE(payload, '$.before.create_time')), 'T', ' ') AS TIMESTAMP(3)) AS update_time,
    LOCALTIMESTAMP AS etl_time
FROM ods_orders_raw;

-- ---------- 校验标记与错误原因 ----------
CREATE TEMPORARY VIEW orders_checked AS
SELECT
    *,
    CONCAT_WS('; ',
        CASE WHEN order_id IS NULL OR order_id <= 0 THEN 'order_id 缺失或非法' END,
        CASE WHEN user_id IS NULL OR CHAR_LENGTH(user_id) = 0 THEN 'user_id 为空' END,
        CASE WHEN product_id IS NULL OR product_id <= 0 THEN 'product_id 缺失或非法' END,
        CASE WHEN amount IS NULL THEN 'amount 缺失或非法' END,
        CASE WHEN amount < 0 THEN 'amount 为负数' END,
        CASE WHEN status IS NULL THEN 'status 缺失或非法' END,
        CASE WHEN create_time IS NULL THEN 'create_time 缺失或非法' END,
        CASE WHEN op NOT IN ('c', 'u', 'd', 'r') THEN 'op 非法' END
    ) AS error_reason
FROM orders_parsed;

-- ---------- 按主键去重形成 changelog（op=d 时下游 WHERE 过滤产生 -D 回撤） ----------
CREATE TEMPORARY VIEW orders_changelog AS
SELECT
    order_id,
    LAST_VALUE(user_id)     AS user_id,
    LAST_VALUE(product_id)  AS product_id,
    LAST_VALUE(amount)      AS amount,
    LAST_VALUE(status)      AS status,
    LAST_VALUE(create_time) AS create_time,
    LAST_VALUE(update_time) AS update_time,
    LAST_VALUE(etl_time)    AS etl_time,
    LAST_VALUE(op)          AS op
FROM orders_checked
WHERE order_id IS NOT NULL
GROUP BY order_id;

-- ---------- Sink：Kafka dwd.order_detail（扁平事件，含 op） ----------
CREATE TEMPORARY TABLE kafka_dwd_order_detail (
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
    'format' = 'json'
);

-- ---------- Sink：Kafka dwd.order_detail_dirty ----------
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

-- ---------- 四路输出作为一个作业提交 ----------
EXECUTE STATEMENT SET
BEGIN
    -- 1) Iceberg dwd.order_detail：主键 upsert（op=d 回撤 -> equality delete 物理删除）
    INSERT INTO iceberg_catalog.dwd.order_detail
    SELECT order_id, user_id, product_id, amount, status, create_time, update_time, etl_time, op
    FROM orders_changelog
    WHERE op <> 'd';

    -- 2) Kafka dwd.order_detail：校验通过的扁平事件（含 op=d，供下游过滤）
    INSERT INTO kafka_dwd_order_detail
    SELECT order_id, user_id, product_id, amount, status, create_time, update_time, etl_time, op
    FROM orders_checked
    WHERE error_reason = '';

    -- 3) Kafka 脏数据通道（原始报文完整留存，不得丢弃）
    INSERT INTO kafka_dwd_dirty
    SELECT payload, 'VALIDATION_ERROR', error_reason, order_id,
           'ods.orders', -1, CAST(-1 AS BIGINT), create_time, LOCALTIMESTAMP
    FROM orders_checked
    WHERE error_reason <> '';

    -- 4) Iceberg 脏数据表（append 留存）
    INSERT INTO iceberg_catalog.dwd.order_detail_dirty
    SELECT payload, 'VALIDATION_ERROR', error_reason, order_id,
           'ods.orders', -1, CAST(-1 AS BIGINT), create_time, LOCALTIMESTAMP
    FROM orders_checked
    WHERE error_reason <> '';
END;
