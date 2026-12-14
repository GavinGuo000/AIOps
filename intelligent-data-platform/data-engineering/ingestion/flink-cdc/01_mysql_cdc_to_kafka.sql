-- ============================================================
-- IDAP 数据采集：MySQL shop -> Flink CDC -> Kafka ODS
-- 组件版本（契约 §2）：Flink 1.18.1 + flink-sql-connector-mysql-cdc 3.0.1
--                     + flink-sql-connector-kafka 3.1.0-1.18
-- 语义：全量快照(initial) + 增量 Binlog 无缝衔接；checkpoint 保存 binlog 位点，
--       故障/重启从 checkpoint/savepoint 断点恢复；Kafka sink 开启
--       exactly-once（事务写），端到端精确一次（详见 README）。
-- 执行（flink-jobmanager 容器内）：
--   ./bin/sql-client.sh -f 01_mysql_cdc_to_kafka.sql
-- 前置：sql/mysql/01_shop.sql 已执行（含 idap_cdc 账号）；
--       kafka topic 已由 ingestion/kafka/init-topics.sh 创建
-- ============================================================

-- ---------- 作业级配置 ----------
SET 'execution.checkpointing.interval' = '30s';          -- checkpoint 间隔：30s
SET 'execution.checkpointing.mode' = 'EXACTLY_ONCE';
SET 'execution.checkpointing.min-pause' = '10s';
SET 'execution.checkpointing.timeout' = '120s';
SET 'execution.checkpointing.externalized-checkpoint-retention' = 'RETAIN_ON_CANCELLATION';
SET 'state.checkpoints.dir' = 'file:///opt/flink/checkpoints';
SET 'parallelism.default' = '1';

-- ---------- 源表：shop.orders（全量 + 增量） ----------
CREATE TEMPORARY TABLE mysql_orders (
    order_id    BIGINT,
    user_id     STRING,
    product_id  BIGINT,
    amount      DECIMAL(18,2),
    status      INT,
    create_time TIMESTAMP(3),
    update_time TIMESTAMP(3),
    PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
    'connector' = 'mysql-cdc',
    'hostname' = 'mysql',
    'port' = '3306',
    'username' = 'idap_cdc',
    'password' = 'cdc_dev_pwd',
    'database-name' = 'shop',
    'table-name' = 'orders',
    -- server-id 区间：并行度 >1 时每个 subtask 分配区间内唯一 id，避免 binlog 客户端冲突
    'server-id' = '5401-5404',
    -- initial：先全量快照再无缝切换增量 binlog；
    -- 断点恢复依赖 checkpoint 中的位点，而非该参数（重启作业仍用 initial 即可，
    -- 从 savepoint/checkpoint 恢复时自动续读位点；无状态重跑才会重新全量）
    'scan.startup.mode' = 'initial',
    'server-time-zone' = 'Asia/Shanghai',
    'scan.incremental.snapshot.enabled' = 'true',
    'scan.incremental.snapshot.chunk.size' = '8096'
);

-- ---------- 源表：shop.users ----------
CREATE TEMPORARY TABLE mysql_users (
    user_id       STRING,
    user_name     STRING,
    phone         STRING,
    email         STRING,
    register_time TIMESTAMP(3),
    status        INT,
    PRIMARY KEY (user_id) NOT ENFORCED
) WITH (
    'connector' = 'mysql-cdc',
    'hostname' = 'mysql',
    'port' = '3306',
    'username' = 'idap_cdc',
    'password' = 'cdc_dev_pwd',
    'database-name' = 'shop',
    'table-name' = 'users',
    'server-id' = '5411-5414',
    'scan.startup.mode' = 'initial',
    'server-time-zone' = 'Asia/Shanghai'
);

-- ---------- 源表：shop.products ----------
CREATE TEMPORARY TABLE mysql_products (
    product_id   BIGINT,
    product_name STRING,
    category     STRING,
    price        DECIMAL(18,2),
    stock        INT,
    create_time  TIMESTAMP(3),
    update_time  TIMESTAMP(3),
    PRIMARY KEY (product_id) NOT ENFORCED
) WITH (
    'connector' = 'mysql-cdc',
    'hostname' = 'mysql',
    'port' = '3306',
    'username' = 'idap_cdc',
    'password' = 'cdc_dev_pwd',
    'database-name' = 'shop',
    'table-name' = 'products',
    'server-id' = '5421-5424',
    'scan.startup.mode' = 'initial',
    'server-time-zone' = 'Asia/Shanghai'
);

-- ---------- Sink：ods.orders（Debezium JSON 信封，key=主键 JSON） ----------
CREATE TEMPORARY TABLE kafka_ods_orders (
    order_id    BIGINT,
    user_id     STRING,
    product_id  BIGINT,
    amount      DECIMAL(18,2),
    status      INT,
    create_time TIMESTAMP(3),
    update_time TIMESTAMP(3),
    PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
    'connector' = 'kafka',
    'topic' = 'ods.orders',
    'properties.bootstrap.servers' = 'kafka:9092',
    'format' = 'debezium-json',                 -- 值：{before,after,op(c/u/d/r)} 信封
    'key.format' = 'json',                      -- key：{"order_id":1001}
    'key.fields' = 'order_id',
    'sink.delivery-guarantee' = 'exactly-once', -- Kafka 事务写，配合 checkpoint 精确一次
    'sink.transactional-id-prefix' = 'idap-cdc-orders',
    'properties.transaction.timeout.ms' = '900000'
);

-- ---------- Sink：ods.users ----------
CREATE TEMPORARY TABLE kafka_ods_users (
    user_id       STRING,
    user_name     STRING,
    phone         STRING,
    email         STRING,
    register_time TIMESTAMP(3),
    status        INT,
    PRIMARY KEY (user_id) NOT ENFORCED
) WITH (
    'connector' = 'kafka',
    'topic' = 'ods.users',
    'properties.bootstrap.servers' = 'kafka:9092',
    'format' = 'debezium-json',
    'key.format' = 'json',
    'key.fields' = 'user_id',
    'sink.delivery-guarantee' = 'exactly-once',
    'sink.transactional-id-prefix' = 'idap-cdc-users',
    'properties.transaction.timeout.ms' = '900000'
);

-- ---------- Sink：ods.products ----------
CREATE TEMPORARY TABLE kafka_ods_products (
    product_id   BIGINT,
    product_name STRING,
    category     STRING,
    price        DECIMAL(18,2),
    stock        INT,
    create_time  TIMESTAMP(3),
    update_time  TIMESTAMP(3),
    PRIMARY KEY (product_id) NOT ENFORCED
) WITH (
    'connector' = 'kafka',
    'topic' = 'ods.products',
    'properties.bootstrap.servers' = 'kafka:9092',
    'format' = 'debezium-json',
    'key.format' = 'json',
    'key.fields' = 'product_id',
    'sink.delivery-guarantee' = 'exactly-once',
    'sink.transactional-id-prefix' = 'idap-cdc-products',
    'properties.transaction.timeout.ms' = '900000'
);

-- ---------- 三条采集链路作为一个作业提交 ----------
EXECUTE STATEMENT SET
BEGIN
    INSERT INTO kafka_ods_orders SELECT * FROM mysql_orders;
    INSERT INTO kafka_ods_users SELECT * FROM mysql_users;
    INSERT INTO kafka_ods_products SELECT * FROM mysql_products;
END;
