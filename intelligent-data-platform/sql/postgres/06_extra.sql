-- ============================================================
-- 06_extra.sql：backend-business 域补充表（契约 §7 公共字段规范）
-- de_query_log：Doris 查询历史（serving 模块，保留 90 天，归档见 scripts/migration）
-- de_scheduler_task：调度任务登记（scheduler 模块，DolphinScheduler 可选集成）
-- 公共字段：id/create_time/update_time/create_by/update_by/deleted
-- ============================================================

-- ------------------------------------------------------------
-- 1. Doris 查询历史表（POST /serving/query 每次执行落一条）
-- ------------------------------------------------------------
CREATE TABLE de_query_log (
    id            BIGINT PRIMARY KEY,
    user_id       BIGINT,
    username      VARCHAR(64),
    database_name VARCHAR(128),
    sql_text      TEXT         NOT NULL,
    row_count     INT          NOT NULL DEFAULT 0,
    elapsed_ms    BIGINT       NOT NULL DEFAULT 0,
    status        VARCHAR(16)  NOT NULL,
    error_message TEXT,
    query_time    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_time   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by     VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by     VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted       SMALLINT     NOT NULL DEFAULT 0
);
CREATE INDEX idx_de_query_log_user ON de_query_log (user_id, query_time);
CREATE INDEX idx_de_query_log_time ON de_query_log (query_time);
CREATE INDEX idx_de_query_log_status ON de_query_log (status);

COMMENT ON TABLE de_query_log IS 'Doris 查询历史表（保留 90 天，定期归档）';
COMMENT ON COLUMN de_query_log.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_query_log.user_id IS '执行人用户 ID（sys_user.id）';
COMMENT ON COLUMN de_query_log.username IS '执行人用户名（冗余便于查询）';
COMMENT ON COLUMN de_query_log.database_name IS '查询目标库（如 ads）';
COMMENT ON COLUMN de_query_log.sql_text IS '实际执行的 SQL（含 LIMIT 补全）';
COMMENT ON COLUMN de_query_log.row_count IS '返回行数';
COMMENT ON COLUMN de_query_log.elapsed_ms IS '执行耗时（毫秒）';
COMMENT ON COLUMN de_query_log.status IS '执行结果：SUCCESS/FAILED/REJECTED（只读校验拦截）';
COMMENT ON COLUMN de_query_log.error_message IS '失败原因';
COMMENT ON COLUMN de_query_log.query_time IS '查询发起时间';
COMMENT ON COLUMN de_query_log.create_time IS '创建时间';
COMMENT ON COLUMN de_query_log.update_time IS '更新时间';
COMMENT ON COLUMN de_query_log.create_by IS '创建人';
COMMENT ON COLUMN de_query_log.update_by IS '更新人';
COMMENT ON COLUMN de_query_log.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 2. 调度任务登记表（/scheduler/tasks CRUD、trigger、status）
-- DolphinScheduler 未配置时仅登记，trigger 返回 50300
-- ------------------------------------------------------------
CREATE TABLE de_scheduler_task (
    id                  BIGINT PRIMARY KEY,
    name                VARCHAR(128) NOT NULL,
    task_type           VARCHAR(32)  NOT NULL DEFAULT 'SPARK',
    target_id           BIGINT,
    cron_expression     VARCHAR(128),
    ds_project_code     BIGINT,
    ds_process_code     BIGINT,
    params_json         TEXT,
    enabled             SMALLINT     NOT NULL DEFAULT 1,
    description         VARCHAR(255),
    last_trigger_time   TIMESTAMPTZ,
    last_trigger_status VARCHAR(16),
    last_error          TEXT,
    create_time         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by           VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by           VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted             SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_de_scheduler_task_name ON de_scheduler_task (name) WHERE deleted = 0;
CREATE INDEX idx_de_scheduler_task_type ON de_scheduler_task (task_type);
CREATE INDEX idx_de_scheduler_task_enabled ON de_scheduler_task (enabled);

COMMENT ON TABLE de_scheduler_task IS '调度任务登记表（DolphinScheduler REST 触发，可选外部服务）';
COMMENT ON COLUMN de_scheduler_task.id IS '主键（雪花 ID）';
COMMENT ON COLUMN de_scheduler_task.name IS '任务名称（未删除记录内唯一）';
COMMENT ON COLUMN de_scheduler_task.task_type IS '调度目标类型：SPARK/FLINK/INGESTION/QUALITY/DS_PROCESS';
COMMENT ON COLUMN de_scheduler_task.target_id IS '平台内目标作业 ID（de_spark_job/de_flink_job/de_data_task/de_quality_rule）';
COMMENT ON COLUMN de_scheduler_task.cron_expression IS 'Cron 表达式（登记用，实际调度由 DolphinScheduler 管理）';
COMMENT ON COLUMN de_scheduler_task.ds_project_code IS 'DolphinScheduler 项目 Code';
COMMENT ON COLUMN de_scheduler_task.ds_process_code IS 'DolphinScheduler 工作流定义 Code';
COMMENT ON COLUMN de_scheduler_task.params_json IS '启动参数 JSON（start-process-instance 的 startParams）';
COMMENT ON COLUMN de_scheduler_task.enabled IS '是否启用：1 启用，0 停用';
COMMENT ON COLUMN de_scheduler_task.description IS '描述';
COMMENT ON COLUMN de_scheduler_task.last_trigger_time IS '最近触发时间';
COMMENT ON COLUMN de_scheduler_task.last_trigger_status IS '最近触发结果：SUCCESS/FAILED';
COMMENT ON COLUMN de_scheduler_task.last_error IS '最近触发失败原因';
COMMENT ON COLUMN de_scheduler_task.create_time IS '创建时间';
COMMENT ON COLUMN de_scheduler_task.update_time IS '更新时间';
COMMENT ON COLUMN de_scheduler_task.create_by IS '创建人';
COMMENT ON COLUMN de_scheduler_task.update_by IS '更新人';
COMMENT ON COLUMN de_scheduler_task.deleted IS '逻辑删除：0 未删除，1 已删除';
