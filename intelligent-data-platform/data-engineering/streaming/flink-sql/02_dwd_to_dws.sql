-- ============================================================
-- 作业二（SQL 等价版）：DWD -> DWS
-- 与 com.idap.streaming.job.DwdToDwsJob 等价：
--   event-time + Watermark（乱序 10s），1 分钟滚动窗口按 product_id+user_id 聚合；
--   发布 Kafka dws.sales_summary；分钟结果按日累计写 Doris ads_product_sales
--   （flink-doris-connector-1.18 1.6.1，Stream Load）；用户日累计发布 dws.order_summary。
-- 执行：
--   ./bin/sql-client.sh -i /opt/flink-jobs/sql/01_catalog.sql -f 02_dwd_to_dws.sql
-- 依赖：flink/lib 需含 flink-doris-connector-1.18-1.6.1.jar
-- 说明：SQL 变体窗口字段为 TIMESTAMP（JSON 输出 ISO 字符串），
--       DataStream 版为 epoch 毫秒；contracts/dws-summary.schema.json 两者均兼容。
-- ============================================================

SET 'execution.checkpointing.interval' = '30s';
SET 'execution.checkpointing.mode' = 'EXACTLY_ONCE';
SET 'execution.checkpointing.externalized-checkpoint-retention' = 'RETAIN_ON_CANCELLATION';
SET 'state.checkpoints.dir' = 'file:///opt/flink/checkpoints';
SET 'table.exec.state.ttl' = '172800000';
SET 'parallelism.default' = '1';

USE CATALOG iceberg_catalog;

-- ---------- 源：dwd.order_detail（扁平 JSON 事件） ----------
CREATE TEMPORARY TABLE dwd_order_source (
    order_id    BIGINT,
    user_id     STRING,
    product_id  BIGINT,
    amount      DECIMAL(18,2),
    status      INT,
    create_time TIMESTAMP(3),
    update_time TIMESTAMP(3),
    etl_time    TIMESTAMP(3),
    op          STRING,
    -- 事件时间：下单时间（缺失回退 ETL 时间）；Watermark 允许乱序 10s
    rowtime AS COALESCE(create_time, etl_time),
    WATERMARK FOR rowtime AS rowtime - INTERVAL '10' SECOND
) WITH (
    'connector' = 'kafka',
    'topic' = 'dwd.order_detail',
    'properties.bootstrap.servers' = 'kafka:9092',
    'properties.group.id' = 'idap-sql-dwd-to-dws',
    'scan.startup.mode' = 'earliest-offset',
    'format' = 'json'
);

-- ---------- 1 分钟滚动窗口聚合（DELETE 事件不参与） ----------
CREATE TEMPORARY VIEW sales_minute AS
SELECT
    TUMBLE_START(rowtime, INTERVAL '1' MINUTE) AS window_start,
    TUMBLE_END(rowtime, INTERVAL '1' MINUTE)   AS window_end,
    product_id,
    user_id,
    COUNT(*)      AS order_count,
    SUM(amount)   AS total_amount,
    AVG(amount)   AS avg_amount
FROM dwd_order_source
WHERE op <> 'd'
GROUP BY TUMBLE(rowtime, INTERVAL '1' MINUTE), product_id, user_id;

-- ---------- Sink：Kafka dws.sales_summary ----------
CREATE TEMPORARY TABLE kafka_dws_sales_summary (
    window_start TIMESTAMP(3),
    window_end   TIMESTAMP(3),
    product_id   BIGINT,
    user_id      STRING,
    order_count  BIGINT,
    total_amount DECIMAL(18,2),
    avg_amount   DECIMAL(18,2)
) WITH (
    'connector' = 'kafka',
    'topic' = 'dws.sales_summary',
    'properties.bootstrap.servers' = 'kafka:9092',
    'format' = 'json'
);

-- ---------- Sink：Doris ads_product_sales（Stream Load，Unique Key 幂等） ----------
CREATE TEMPORARY TABLE doris_ads_product_sales (
    product_id   BIGINT,
    stat_date    DATE,
    order_count  BIGINT,
    total_amount DECIMAL(18,2),
    avg_amount   DECIMAL(18,2),
    update_time  TIMESTAMP(3),
    PRIMARY KEY (product_id, stat_date) NOT ENFORCED
) WITH (
    'connector' = 'doris',
    'fenodes' = 'doris-fe:8030',
    'table.identifier' = 'ads.ads_product_sales',
    'username' = 'root',
    'password' = '',
    'sink.label-prefix' = 'idap_sql_dws_product_sales',
    'sink.properties.format' = 'json',
    'sink.properties.read_json_by_line' = 'true'
);

-- ---------- Sink：Kafka dws.order_summary（用户日累计） ----------
CREATE TEMPORARY TABLE kafka_dws_order_summary (
    stat_date    DATE,
    user_id      STRING,
    order_count  BIGINT,
    total_amount DECIMAL(18,2),
    avg_amount   DECIMAL(18,2),
    update_time  TIMESTAMP(3)
) WITH (
    'connector' = 'kafka',
    'topic' = 'dws.order_summary',
    'properties.bootstrap.servers' = 'kafka:9092',
    'format' = 'json'
);

-- ---------- 三路输出作为一个作业提交 ----------
EXECUTE STATEMENT SET
BEGIN
    -- 1) 分钟窗口结果发布 Kafka
    INSERT INTO kafka_dws_sales_summary
    SELECT window_start, window_end, product_id, user_id, order_count, total_amount, avg_amount
    FROM sales_minute;

    -- 2) 商品日累计（连续聚合，回撤流由 Doris Unique Key 幂等吸收）
    INSERT INTO doris_ads_product_sales
    SELECT
        product_id,
        CAST(window_start AS DATE) AS stat_date,
        SUM(order_count)           AS order_count,
        SUM(total_amount)          AS total_amount,
        SUM(total_amount) / SUM(order_count) AS avg_amount,
        LOCALTIMESTAMP             AS update_time
    FROM sales_minute
    GROUP BY product_id, CAST(window_start AS DATE);

    -- 3) 用户日累计发布 Kafka
    INSERT INTO kafka_dws_order_summary
    SELECT
        CAST(window_start AS DATE) AS stat_date,
        user_id,
        SUM(order_count)           AS order_count,
        SUM(total_amount)          AS total_amount,
        SUM(total_amount) / SUM(order_count) AS avg_amount,
        LOCALTIMESTAMP             AS update_time
    FROM sales_minute
    GROUP BY CAST(window_start AS DATE), user_id;
END;
