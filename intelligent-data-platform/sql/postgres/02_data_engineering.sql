-- ============================================================
-- 02_data_engineering.sql：数据工程 de_* 表（契约 §7/§9.2，归属 backend-core）
-- 字段设计支撑契约 §9 API：datasources/ingestion/kafka/streaming/
-- lakehouse/batch/serving/governance
-- 公共字段：id/create_time/update_time/create_by/update_by/deleted
-- ============================================================

-- ------------------------------------------------------------
-- 1. 数据源表（/datasources CRUD、test、databases/tables/columns）
-- ------------------------------------------------------------
CREATE TABLE de_datasource (
    id               BIGINT PRIMARY KEY,
    name             VARCHAR(128) NOT NULL,
    type             VARCHAR(32)  NOT NULL,
    host             VARCHAR(255) NOT NULL,
    port             INT          NOT NULL,
    database_name    VARCHAR(128),
    username         VARCHAR(128),
    password         VARCHAR(255),
    jdbc_params      VARCHAR(512),
    description      VARCHAR(255),
    status           SMALLINT     NOT NULL DEFAULT 1,
    last_test_time   TIMESTAMPTZ,
    last_test_result SMALLINT,
    create_time      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by        VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by        VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted          SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_datasource_name ON de_datasource (name) WHERE deleted = 0;
CREATE INDEX idx_de_datasource_type ON de_datasource (type);

COMMENT ON TABLE de_datasource IS '数据源登记表（MySQL/PostgreSQL/Doris）';
COMMENT ON COLUMN de_datasource.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_datasource.name IS '数据源名称（未删除记录内唯一）';
COMMENT ON COLUMN de_datasource.type IS '类型：MYSQL/POSTGRESQL/DORIS';
COMMENT ON COLUMN de_datasource.host IS '主机地址（服务名或 IP）';
COMMENT ON COLUMN de_datasource.port IS '端口';
COMMENT ON COLUMN de_datasource.database_name IS '默认数据库名';
COMMENT ON COLUMN de_datasource.username IS '连接用户名';
COMMENT ON COLUMN de_datasource.password IS '连接密码（生产须加密存储，开发默认值见 .env.example）';
COMMENT ON COLUMN de_datasource.jdbc_params IS 'JDBC 附加参数（如 useSSL=false&serverTimezone=Asia/Shanghai）';
COMMENT ON COLUMN de_datasource.description IS '描述';
COMMENT ON COLUMN de_datasource.status IS '状态：1 启用，0 禁用';
COMMENT ON COLUMN de_datasource.last_test_time IS '最近连接测试时间';
COMMENT ON COLUMN de_datasource.last_test_result IS '最近连接测试结果：1 成功，0 失败';
COMMENT ON COLUMN de_datasource.create_time IS '创建时间';
COMMENT ON COLUMN de_datasource.update_time IS '更新时间';
COMMENT ON COLUMN de_datasource.create_by IS '创建人';
COMMENT ON COLUMN de_datasource.update_by IS '更新人';
COMMENT ON COLUMN de_datasource.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 2. 数据采集任务表（/ingestion/tasks CRUD、start/stop/status/logs）
-- ------------------------------------------------------------
CREATE TABLE de_data_task (
    id                    BIGINT PRIMARY KEY,
    name                  VARCHAR(128) NOT NULL,
    datasource_id         BIGINT       NOT NULL,
    task_type             VARCHAR(32)  NOT NULL DEFAULT 'FULL_INCREMENT',
    source_database       VARCHAR(128) NOT NULL,
    source_table          VARCHAR(128) NOT NULL,
    target_topic          VARCHAR(128) NOT NULL,
    flink_job_id          BIGINT,
    parallelism           INT          NOT NULL DEFAULT 1,
    checkpoint_interval_ms BIGINT      NOT NULL DEFAULT 60000,
    startup_mode          VARCHAR(32)  NOT NULL DEFAULT 'initial',
    config_json           TEXT,
    status                VARCHAR(32)  NOT NULL DEFAULT 'DRAFT',
    last_error            TEXT,
    started_time          TIMESTAMPTZ,
    stopped_time          TIMESTAMPTZ,
    create_time           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by             VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by             VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted               SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_data_task_name ON de_data_task (name) WHERE deleted = 0;
CREATE INDEX idx_de_data_task_datasource ON de_data_task (datasource_id);
CREATE INDEX idx_de_data_task_status ON de_data_task (status);

COMMENT ON TABLE de_data_task IS 'Flink CDC 数据采集任务表（MySQL→Kafka）';
COMMENT ON COLUMN de_data_task.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_data_task.name IS '任务名称';
COMMENT ON COLUMN de_data_task.datasource_id IS '源数据源 ID（de_datasource.id）';
COMMENT ON COLUMN de_data_task.task_type IS '任务类型：FULL 全量/INCREMENT 增量/FULL_INCREMENT 全量+增量';
COMMENT ON COLUMN de_data_task.source_database IS '源数据库（如 shop）';
COMMENT ON COLUMN de_data_task.source_table IS '源数据表（如 orders）';
COMMENT ON COLUMN de_data_task.target_topic IS '目标 Kafka Topic（如 ods.orders）';
COMMENT ON COLUMN de_data_task.flink_job_id IS '关联 Flink 作业记录 ID（de_flink_job.id）';
COMMENT ON COLUMN de_data_task.parallelism IS '作业并行度';
COMMENT ON COLUMN de_data_task.checkpoint_interval_ms IS 'Checkpoint 间隔（毫秒），断点恢复依赖';
COMMENT ON COLUMN de_data_task.startup_mode IS 'CDC 启动模式：initial/latest-offset/earliest-offset/specific-offset';
COMMENT ON COLUMN de_data_task.config_json IS '扩展配置 JSON（server-id、分块大小等）';
COMMENT ON COLUMN de_data_task.status IS '状态：DRAFT/RUNNING/STOPPED/FAILED';
COMMENT ON COLUMN de_data_task.last_error IS '最近异常信息';
COMMENT ON COLUMN de_data_task.started_time IS '最近启动时间';
COMMENT ON COLUMN de_data_task.stopped_time IS '最近停止时间';
COMMENT ON COLUMN de_data_task.create_time IS '创建时间';
COMMENT ON COLUMN de_data_task.update_time IS '更新时间';
COMMENT ON COLUMN de_data_task.create_by IS '创建人';
COMMENT ON COLUMN de_data_task.update_by IS '更新人';
COMMENT ON COLUMN de_data_task.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 3. Flink 作业表（/streaming/jobs CRUD、submit/stop/status/logs、flink/overview）
-- ------------------------------------------------------------
CREATE TABLE de_flink_job (
    id                    BIGINT PRIMARY KEY,
    name                  VARCHAR(128) NOT NULL,
    job_type              VARCHAR(32)  NOT NULL DEFAULT 'JAR',
    jar_path              VARCHAR(512),
    entry_class           VARCHAR(255),
    flink_job_id          VARCHAR(64),
    parallelism           INT          NOT NULL DEFAULT 1,
    checkpoint_interval_ms BIGINT      NOT NULL DEFAULT 60000,
    savepoint_path        VARCHAR(512),
    job_config            TEXT,
    status                VARCHAR(32)  NOT NULL DEFAULT 'CREATED',
    submit_time           TIMESTAMPTZ,
    end_time              TIMESTAMPTZ,
    last_error            TEXT,
    create_time           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by             VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by             VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted               SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_flink_job_name ON de_flink_job (name) WHERE deleted = 0;
CREATE INDEX idx_de_flink_job_status ON de_flink_job (status);
CREATE INDEX idx_de_flink_job_flink_id ON de_flink_job (flink_job_id);

COMMENT ON TABLE de_flink_job IS 'Flink 实时计算作业表（REST http://flink-jobmanager:8081）';
COMMENT ON COLUMN de_flink_job.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_flink_job.name IS '作业名称';
COMMENT ON COLUMN de_flink_job.job_type IS '作业类型：JAR/SQL/CDC';
COMMENT ON COLUMN de_flink_job.jar_path IS '作业 jar 路径（共享卷 flink-jobs，如 /opt/flink-jobs/ods2dwd.jar）';
COMMENT ON COLUMN de_flink_job.entry_class IS '入口类全限定名';
COMMENT ON COLUMN de_flink_job.flink_job_id IS 'Flink 运行时 JobID（提交后回填）';
COMMENT ON COLUMN de_flink_job.parallelism IS '并行度';
COMMENT ON COLUMN de_flink_job.checkpoint_interval_ms IS 'Checkpoint 间隔（毫秒）';
COMMENT ON COLUMN de_flink_job.savepoint_path IS 'Savepoint/Checkpoint 恢复路径';
COMMENT ON COLUMN de_flink_job.job_config IS '作业参数 JSON（Kafka/Iceberg/Doris 连接与业务参数）';
COMMENT ON COLUMN de_flink_job.status IS '状态：CREATED/SUBMITTED/RUNNING/STOPPED/FAILED/FINISHED';
COMMENT ON COLUMN de_flink_job.submit_time IS '最近提交时间';
COMMENT ON COLUMN de_flink_job.end_time IS '最近结束时间';
COMMENT ON COLUMN de_flink_job.last_error IS '最近异常信息（/jobs/{id}/exceptions）';
COMMENT ON COLUMN de_flink_job.create_time IS '创建时间';
COMMENT ON COLUMN de_flink_job.update_time IS '更新时间';
COMMENT ON COLUMN de_flink_job.create_by IS '创建人';
COMMENT ON COLUMN de_flink_job.update_by IS '更新人';
COMMENT ON COLUMN de_flink_job.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 4. Spark 作业表（/batch/jobs CRUD、submit/stop/status/logs）
-- ------------------------------------------------------------
CREATE TABLE de_spark_job (
    id                  BIGINT PRIMARY KEY,
    name                VARCHAR(128) NOT NULL,
    job_type            VARCHAR(32)  NOT NULL DEFAULT 'JAR',
    jar_path            VARCHAR(512),
    main_class          VARCHAR(255),
    spark_sql           TEXT,
    app_args            TEXT,
    driver_memory       VARCHAR(16)  NOT NULL DEFAULT '1g',
    executor_memory     VARCHAR(16)  NOT NULL DEFAULT '1g',
    executor_cores      INT          NOT NULL DEFAULT 1,
    num_executors       INT          NOT NULL DEFAULT 2,
    spark_submission_id VARCHAR(128),
    config_json         TEXT,
    status              VARCHAR(32)  NOT NULL DEFAULT 'CREATED',
    submit_time         TIMESTAMPTZ,
    end_time            TIMESTAMPTZ,
    last_error          TEXT,
    create_time         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by           VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by           VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted             SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_spark_job_name ON de_spark_job (name) WHERE deleted = 0;
CREATE INDEX idx_de_spark_job_status ON de_spark_job (status);

COMMENT ON TABLE de_spark_job IS 'Spark 离线计算作业表（Standalone REST http://spark-master:6066）';
COMMENT ON COLUMN de_spark_job.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_spark_job.name IS '作业名称';
COMMENT ON COLUMN de_spark_job.job_type IS '作业类型：JAR/SQL';
COMMENT ON COLUMN de_spark_job.jar_path IS '作业 jar 路径（共享卷 spark-jobs，如 /opt/spark-jobs/order-daily.jar）';
COMMENT ON COLUMN de_spark_job.main_class IS '主类全限定名';
COMMENT ON COLUMN de_spark_job.spark_sql IS 'Spark SQL 文本（SQL 类型作业）';
COMMENT ON COLUMN de_spark_job.app_args IS '应用参数（JSON 数组或空格分隔）';
COMMENT ON COLUMN de_spark_job.driver_memory IS 'Driver 内存';
COMMENT ON COLUMN de_spark_job.executor_memory IS 'Executor 内存';
COMMENT ON COLUMN de_spark_job.executor_cores IS 'Executor 核数';
COMMENT ON COLUMN de_spark_job.num_executors IS 'Executor 数量';
COMMENT ON COLUMN de_spark_job.spark_submission_id IS 'Spark REST 提交 ID（create 返回，status/kill 用）';
COMMENT ON COLUMN de_spark_job.config_json IS '扩展配置 JSON（Iceberg catalog、Doris Stream Load 等）';
COMMENT ON COLUMN de_spark_job.status IS '状态：CREATED/SUBMITTED/RUNNING/STOPPED/FAILED/FINISHED';
COMMENT ON COLUMN de_spark_job.submit_time IS '最近提交时间';
COMMENT ON COLUMN de_spark_job.end_time IS '最近结束时间';
COMMENT ON COLUMN de_spark_job.last_error IS '最近异常信息';
COMMENT ON COLUMN de_spark_job.create_time IS '创建时间';
COMMENT ON COLUMN de_spark_job.update_time IS '更新时间';
COMMENT ON COLUMN de_spark_job.create_by IS '创建人';
COMMENT ON COLUMN de_spark_job.update_by IS '更新人';
COMMENT ON COLUMN de_spark_job.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 5. Kafka Topic 登记表（/kafka/topics、partitions、consumer-groups、lag、messages）
-- 运行时信息以 AdminClient 实时查询为准，本表为平台登记/描述
-- ------------------------------------------------------------
CREATE TABLE de_kafka_topic (
    id                BIGINT PRIMARY KEY,
    topic_name        VARCHAR(255) NOT NULL,
    partitions        INT          NOT NULL DEFAULT 3,
    replication_factor SMALLINT    NOT NULL DEFAULT 1,
    cleanup_policy    VARCHAR(32)  NOT NULL DEFAULT 'delete',
    retention_ms      BIGINT       NOT NULL DEFAULT 604800000,
    description       VARCHAR(255),
    status            SMALLINT     NOT NULL DEFAULT 1,
    create_time       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by         VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by         VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted           SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_kafka_topic_name ON de_kafka_topic (topic_name) WHERE deleted = 0;

COMMENT ON TABLE de_kafka_topic IS 'Kafka Topic 登记表（运行时分区/积压以 AdminClient 为准）';
COMMENT ON COLUMN de_kafka_topic.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_kafka_topic.topic_name IS 'Topic 名称（如 ods.orders/dwd.order_detail）';
COMMENT ON COLUMN de_kafka_topic.partitions IS '分区数';
COMMENT ON COLUMN de_kafka_topic.replication_factor IS '副本因子（单节点为 1）';
COMMENT ON COLUMN de_kafka_topic.cleanup_policy IS '清理策略：delete/compact';
COMMENT ON COLUMN de_kafka_topic.retention_ms IS '保留时长（毫秒，默认 7 天）';
COMMENT ON COLUMN de_kafka_topic.description IS '描述';
COMMENT ON COLUMN de_kafka_topic.status IS '状态：1 正常，0 停用';
COMMENT ON COLUMN de_kafka_topic.create_time IS '创建时间';
COMMENT ON COLUMN de_kafka_topic.update_time IS '更新时间';
COMMENT ON COLUMN de_kafka_topic.create_by IS '创建人';
COMMENT ON COLUMN de_kafka_topic.update_by IS '更新人';
COMMENT ON COLUMN de_kafka_topic.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 6. Iceberg Catalog 表（/lakehouse/catalogs CRUD、databases、tables）
-- ------------------------------------------------------------
CREATE TABLE de_iceberg_catalog (
    id           BIGINT PRIMARY KEY,
    name         VARCHAR(128) NOT NULL,
    catalog_type VARCHAR(32)  NOT NULL DEFAULT 'JDBC',
    uri          VARCHAR(512) NOT NULL,
    warehouse    VARCHAR(512) NOT NULL,
    s3_endpoint  VARCHAR(512),
    properties   TEXT,
    description  VARCHAR(255),
    status       SMALLINT     NOT NULL DEFAULT 1,
    create_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by    VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by    VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted      SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_iceberg_catalog_name ON de_iceberg_catalog (name) WHERE deleted = 0;

COMMENT ON TABLE de_iceberg_catalog IS 'Iceberg Catalog 登记表（JdbcCatalog + MinIO）';
COMMENT ON COLUMN de_iceberg_catalog.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_iceberg_catalog.name IS 'Catalog 名称';
COMMENT ON COLUMN de_iceberg_catalog.catalog_type IS 'Catalog 类型：JDBC（契约固定方案）';
COMMENT ON COLUMN de_iceberg_catalog.uri IS 'JdbcCatalog URI（jdbc:postgresql://postgres:5432/iceberg_catalog）';
COMMENT ON COLUMN de_iceberg_catalog.warehouse IS '仓库根路径（s3://warehouse/）';
COMMENT ON COLUMN de_iceberg_catalog.s3_endpoint IS 'S3 兼容端点（MINIO_ENDPOINT）';
COMMENT ON COLUMN de_iceberg_catalog.properties IS '附加属性 JSON（s3.path-style-access=true 等；密钥从环境变量读取，不落库）';
COMMENT ON COLUMN de_iceberg_catalog.description IS '描述';
COMMENT ON COLUMN de_iceberg_catalog.status IS '状态：1 启用，0 禁用';
COMMENT ON COLUMN de_iceberg_catalog.create_time IS '创建时间';
COMMENT ON COLUMN de_iceberg_catalog.update_time IS '更新时间';
COMMENT ON COLUMN de_iceberg_catalog.create_by IS '创建人';
COMMENT ON COLUMN de_iceberg_catalog.update_by IS '更新人';
COMMENT ON COLUMN de_iceberg_catalog.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 7. Iceberg 表登记（/lakehouse/tables/{id} schema/partitions/snapshots、preview、maintenance）
-- ------------------------------------------------------------
CREATE TABLE de_iceberg_table (
    id                 BIGINT PRIMARY KEY,
    catalog_id         BIGINT       NOT NULL,
    database_name      VARCHAR(128) NOT NULL,
    table_name         VARCHAR(128) NOT NULL,
    layer              VARCHAR(16),
    location           VARCHAR(512),
    schema_json        TEXT,
    partition_spec     VARCHAR(512),
    primary_keys       VARCHAR(255),
    format_version     SMALLINT     NOT NULL DEFAULT 2,
    current_snapshot_id BIGINT,
    description        VARCHAR(255),
    status             SMALLINT     NOT NULL DEFAULT 1,
    create_time        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by          VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by          VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted            SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_iceberg_table ON de_iceberg_table (catalog_id, database_name, table_name) WHERE deleted = 0;
CREATE INDEX idx_de_iceberg_table_layer ON de_iceberg_table (layer);

COMMENT ON TABLE de_iceberg_table IS 'Iceberg 表登记表（schema/快照运行时以 Iceberg API 为准）';
COMMENT ON COLUMN de_iceberg_table.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_iceberg_table.catalog_id IS '所属 Catalog ID（de_iceberg_catalog.id）';
COMMENT ON COLUMN de_iceberg_table.database_name IS '命名空间/库名';
COMMENT ON COLUMN de_iceberg_table.table_name IS '表名';
COMMENT ON COLUMN de_iceberg_table.layer IS '数仓分层：ODS/DWD/DIM/DWS/ADS';
COMMENT ON COLUMN de_iceberg_table.location IS '表存储路径（s3://warehouse/...）';
COMMENT ON COLUMN de_iceberg_table.schema_json IS '最近同步的 Schema JSON（字段/类型/注释）';
COMMENT ON COLUMN de_iceberg_table.partition_spec IS '分区规格描述（如 days(create_time)）';
COMMENT ON COLUMN de_iceberg_table.primary_keys IS '主键字段（逗号分隔，DWD equality delete upsert 用）';
COMMENT ON COLUMN de_iceberg_table.format_version IS 'Iceberg 格式版本：1/2';
COMMENT ON COLUMN de_iceberg_table.current_snapshot_id IS '最近同步的快照 ID';
COMMENT ON COLUMN de_iceberg_table.description IS '描述';
COMMENT ON COLUMN de_iceberg_table.status IS '状态：1 正常，0 停用';
COMMENT ON COLUMN de_iceberg_table.create_time IS '创建时间';
COMMENT ON COLUMN de_iceberg_table.update_time IS '更新时间';
COMMENT ON COLUMN de_iceberg_table.create_by IS '创建人';
COMMENT ON COLUMN de_iceberg_table.update_by IS '更新人';
COMMENT ON COLUMN de_iceberg_table.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 8. 数据质量规则表（/governance/rules CRUD、execute）
-- ------------------------------------------------------------
CREATE TABLE de_quality_rule (
    id             BIGINT PRIMARY KEY,
    name           VARCHAR(128) NOT NULL,
    rule_type      VARCHAR(32)  NOT NULL,
    severity       VARCHAR(16)  NOT NULL DEFAULT 'WARN',
    target_type    VARCHAR(32)  NOT NULL,
    catalog_id     BIGINT,
    datasource_id  BIGINT,
    database_name  VARCHAR(128),
    table_name     VARCHAR(128) NOT NULL,
    column_name    VARCHAR(128),
    rule_expression VARCHAR(512),
    enabled        SMALLINT     NOT NULL DEFAULT 1,
    description    VARCHAR(255),
    create_time    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by      VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by      VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted        SMALLINT     NOT NULL DEFAULT 0
);
CREATE INDEX idx_de_quality_rule_target ON de_quality_rule (target_type, database_name, table_name);
CREATE INDEX idx_de_quality_rule_type ON de_quality_rule (rule_type);

COMMENT ON TABLE de_quality_rule IS '数据质量规则表';
COMMENT ON COLUMN de_quality_rule.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_quality_rule.name IS '规则名称';
COMMENT ON COLUMN de_quality_rule.rule_type IS '规则类型：NOT_NULL/UNIQUE/GREATER_THAN/LESS_THAN/RANGE/REGEX/TIMELINESS';
COMMENT ON COLUMN de_quality_rule.severity IS '严重级别：ERROR 阻断下游，WARN 记录告警';
COMMENT ON COLUMN de_quality_rule.target_type IS '目标类型：DORIS/ICEBERG/KAFKA/MYSQL';
COMMENT ON COLUMN de_quality_rule.catalog_id IS 'Iceberg Catalog ID（target_type=ICEBERG 时）';
COMMENT ON COLUMN de_quality_rule.datasource_id IS '数据源 ID（target_type=MYSQL/DORIS 时）';
COMMENT ON COLUMN de_quality_rule.database_name IS '目标库名';
COMMENT ON COLUMN de_quality_rule.table_name IS '目标表名（Kafka 时为 topic）';
COMMENT ON COLUMN de_quality_rule.column_name IS '目标字段（UNIQUE 可空表示整行）';
COMMENT ON COLUMN de_quality_rule.rule_expression IS '规则参数（阈值/区间/正则/时效分钟数，JSON 或字面量）';
COMMENT ON COLUMN de_quality_rule.enabled IS '是否启用：1 启用，0 停用';
COMMENT ON COLUMN de_quality_rule.description IS '描述';
COMMENT ON COLUMN de_quality_rule.create_time IS '创建时间';
COMMENT ON COLUMN de_quality_rule.update_time IS '更新时间';
COMMENT ON COLUMN de_quality_rule.create_by IS '创建人';
COMMENT ON COLUMN de_quality_rule.update_by IS '更新人';
COMMENT ON COLUMN de_quality_rule.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 9. 数据质量结果表（/governance/results）
-- ------------------------------------------------------------
CREATE TABLE de_quality_result (
    id           BIGINT PRIMARY KEY,
    rule_id      BIGINT       NOT NULL,
    rule_name    VARCHAR(128),
    target_table VARCHAR(255),
    check_time   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    total_count  BIGINT       NOT NULL DEFAULT 0,
    pass_count   BIGINT       NOT NULL DEFAULT 0,
    fail_count   BIGINT       NOT NULL DEFAULT 0,
    pass_rate    NUMERIC(5,2),
    status       VARCHAR(16)  NOT NULL,
    detail_json  TEXT,
    create_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by    VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by    VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted      SMALLINT     NOT NULL DEFAULT 0
);
CREATE INDEX idx_de_quality_result_rule ON de_quality_result (rule_id);
CREATE INDEX idx_de_quality_result_time ON de_quality_result (check_time);

COMMENT ON TABLE de_quality_result IS '数据质量检查结果表（保留 90 天，定期归档）';
COMMENT ON COLUMN de_quality_result.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_quality_result.rule_id IS '规则 ID（de_quality_rule.id）';
COMMENT ON COLUMN de_quality_result.rule_name IS '规则名称（冗余便于查询）';
COMMENT ON COLUMN de_quality_result.target_table IS '目标表（库.表）';
COMMENT ON COLUMN de_quality_result.check_time IS '检查时间';
COMMENT ON COLUMN de_quality_result.total_count IS '检查总行数';
COMMENT ON COLUMN de_quality_result.pass_count IS '通过行数';
COMMENT ON COLUMN de_quality_result.fail_count IS '失败行数';
COMMENT ON COLUMN de_quality_result.pass_rate IS '通过率（百分比）';
COMMENT ON COLUMN de_quality_result.status IS '结果：PASS/FAIL/WARN';
COMMENT ON COLUMN de_quality_result.detail_json IS '失败明细/样例 JSON';
COMMENT ON COLUMN de_quality_result.create_time IS '创建时间';
COMMENT ON COLUMN de_quality_result.update_time IS '更新时间';
COMMENT ON COLUMN de_quality_result.create_by IS '创建人';
COMMENT ON COLUMN de_quality_result.update_by IS '更新人';
COMMENT ON COLUMN de_quality_result.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 10. 元数据表（/governance/metadata）
-- ------------------------------------------------------------
CREATE TABLE de_metadata (
    id               BIGINT PRIMARY KEY,
    source_type      VARCHAR(32)  NOT NULL,
    datasource_id    BIGINT,
    catalog_id       BIGINT,
    database_name    VARCHAR(128) NOT NULL,
    table_name       VARCHAR(128) NOT NULL,
    column_name      VARCHAR(128),
    column_type      VARCHAR(128),
    column_comment   VARCHAR(512),
    is_primary_key   SMALLINT     NOT NULL DEFAULT 0,
    is_nullable      SMALLINT     NOT NULL DEFAULT 1,
    ordinal_position INT,
    extra_json       TEXT,
    synced_time      TIMESTAMPTZ,
    create_time      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by        VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by        VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted          SMALLINT     NOT NULL DEFAULT 0
);
CREATE INDEX idx_de_metadata_table ON de_metadata (source_type, database_name, table_name);
CREATE INDEX idx_de_metadata_datasource ON de_metadata (datasource_id);

COMMENT ON TABLE de_metadata IS '元数据表（MySQL/Kafka/Iceberg/Doris 库表字段采集）';
COMMENT ON COLUMN de_metadata.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_metadata.source_type IS '来源类型：MYSQL/KAFKA/ICEBERG/DORIS/POSTGRESQL';
COMMENT ON COLUMN de_metadata.datasource_id IS '数据源 ID（关系型来源）';
COMMENT ON COLUMN de_metadata.catalog_id IS 'Iceberg Catalog ID（ICEBERG 来源）';
COMMENT ON COLUMN de_metadata.database_name IS '库名/命名空间（Kafka 为集群标识）';
COMMENT ON COLUMN de_metadata.table_name IS '表名/Topic 名';
COMMENT ON COLUMN de_metadata.column_name IS '字段名（表级记录为空）';
COMMENT ON COLUMN de_metadata.column_type IS '字段类型';
COMMENT ON COLUMN de_metadata.column_comment IS '字段注释';
COMMENT ON COLUMN de_metadata.is_primary_key IS '是否主键：1 是，0 否';
COMMENT ON COLUMN de_metadata.is_nullable IS '是否可空：1 是，0 否';
COMMENT ON COLUMN de_metadata.ordinal_position IS '字段序号';
COMMENT ON COLUMN de_metadata.extra_json IS '扩展信息 JSON（分区/行数/存储格式等）';
COMMENT ON COLUMN de_metadata.synced_time IS '最近采集同步时间';
COMMENT ON COLUMN de_metadata.create_time IS '创建时间';
COMMENT ON COLUMN de_metadata.update_time IS '更新时间';
COMMENT ON COLUMN de_metadata.create_by IS '创建人';
COMMENT ON COLUMN de_metadata.update_by IS '更新人';
COMMENT ON COLUMN de_metadata.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 11. 血缘表（/governance/lineage?table=，契约 §11）
-- 覆盖 MySQL→Kafka→Flink→Iceberg→Spark→Doris
-- ------------------------------------------------------------
CREATE TABLE de_lineage (
    id           BIGINT PRIMARY KEY,
    source_type  VARCHAR(32)  NOT NULL,
    source_name  VARCHAR(255) NOT NULL,
    target_type  VARCHAR(32)  NOT NULL,
    target_name  VARCHAR(255) NOT NULL,
    job_name     VARCHAR(128),
    job_type     VARCHAR(32),
    description  VARCHAR(255),
    create_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by    VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by    VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted      SMALLINT     NOT NULL DEFAULT 0
);
CREATE INDEX idx_de_lineage_source ON de_lineage (source_type, source_name);
CREATE INDEX idx_de_lineage_target ON de_lineage (target_type, target_name);

COMMENT ON TABLE de_lineage IS '数据血缘表（source→target，由作业登记/解析维护）';
COMMENT ON COLUMN de_lineage.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_lineage.source_type IS '源类型：MYSQL/KAFKA/ICEBERG/DORIS';
COMMENT ON COLUMN de_lineage.source_name IS '源名称（库.表或 topic）';
COMMENT ON COLUMN de_lineage.target_type IS '目标类型：MYSQL/KAFKA/ICEBERG/DORIS';
COMMENT ON COLUMN de_lineage.target_name IS '目标名称（库.表或 topic）';
COMMENT ON COLUMN de_lineage.job_name IS '产生血缘的作业名称';
COMMENT ON COLUMN de_lineage.job_type IS '作业类型：CDC/FLINK/SPARK/STREAM_LOAD';
COMMENT ON COLUMN de_lineage.description IS '描述';
COMMENT ON COLUMN de_lineage.create_time IS '创建时间';
COMMENT ON COLUMN de_lineage.update_time IS '更新时间';
COMMENT ON COLUMN de_lineage.create_by IS '创建人';
COMMENT ON COLUMN de_lineage.update_by IS '更新人';
COMMENT ON COLUMN de_lineage.deleted IS '逻辑删除：0 未删除，1 已删除';
