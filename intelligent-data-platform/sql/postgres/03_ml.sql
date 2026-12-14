-- ============================================================
-- 03_ml.sql  MLOps 域（ml_*）表结构
-- 归属：ml 域（ml-api 读写，Java platform-ml 仅代理）
-- 数据库：idap（PostgreSQL 16，pgvector 镜像）
-- 公共字段：id BIGSERIAL / create_time / update_time / create_by / update_by / deleted
-- 日志表 ml_inference_log 不带 deleted，保留周期 90 天（归档脚本见 scripts/migration）
-- MLflow 内部表位于独立 mlflow 库，由 MLflow 自管，本脚本不得复制
-- ============================================================

-- ------------------------------------------------------------
-- 1. 数据集
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_dataset (
    id              BIGSERIAL PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    description     VARCHAR(512),
    source_type     VARCHAR(16)  NOT NULL,
    source_config   JSONB,
    storage_path    VARCHAR(512),
    file_format     VARCHAR(16),
    row_count       BIGINT,
    column_count    INTEGER,
    schema_json     JSONB,
    stats_json      JSONB,
    current_version VARCHAR(32),
    status          VARCHAR(16)  NOT NULL DEFAULT 'INIT',
    create_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by       VARCHAR(64),
    update_by       VARCHAR(64),
    deleted         SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_ml_dataset_name ON ml_dataset (name) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_ml_dataset_source_type ON ml_dataset (source_type);
CREATE INDEX IF NOT EXISTS idx_ml_dataset_create_time ON ml_dataset (create_time);

COMMENT ON TABLE  ml_dataset IS '机器学习数据集（来源：CSV/PARQUET/ICEBERG/DORIS）';
COMMENT ON COLUMN ml_dataset.id IS '主键，自增';
COMMENT ON COLUMN ml_dataset.name IS '数据集名称（未删除记录内唯一）';
COMMENT ON COLUMN ml_dataset.description IS '描述';
COMMENT ON COLUMN ml_dataset.source_type IS '来源类型：CSV/PARQUET/ICEBERG/DORIS';
COMMENT ON COLUMN ml_dataset.source_config IS '来源配置 JSON：Iceberg 表名/catalog、Doris 库表/SQL、文件路径等';
COMMENT ON COLUMN ml_dataset.storage_path IS '本地/对象存储路径（上传文件或物化快照）';
COMMENT ON COLUMN ml_dataset.file_format IS '文件格式：csv/parquet';
COMMENT ON COLUMN ml_dataset.row_count IS '行数（最近一次加载统计）';
COMMENT ON COLUMN ml_dataset.column_count IS '列数';
COMMENT ON COLUMN ml_dataset.schema_json IS '列结构 JSON：[{name,dtype}]';
COMMENT ON COLUMN ml_dataset.stats_json IS '数据统计 JSON（缺失率/数值分布/类别 TopN）';
COMMENT ON COLUMN ml_dataset.current_version IS '当前版本号，如 v1';
COMMENT ON COLUMN ml_dataset.status IS '状态：INIT/READY/ERROR';
COMMENT ON COLUMN ml_dataset.create_time IS '创建时间';
COMMENT ON COLUMN ml_dataset.update_time IS '更新时间';
COMMENT ON COLUMN ml_dataset.create_by IS '创建人';
COMMENT ON COLUMN ml_dataset.update_by IS '更新人';
COMMENT ON COLUMN ml_dataset.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 2. 数据集版本
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_dataset_version (
    id            BIGSERIAL PRIMARY KEY,
    dataset_id    BIGINT       NOT NULL,
    version       VARCHAR(32)  NOT NULL,
    storage_path  VARCHAR(512),
    source_config JSONB,
    row_count     BIGINT,
    column_count  INTEGER,
    schema_json   JSONB,
    change_log    VARCHAR(512),
    create_time   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by     VARCHAR(64),
    update_by     VARCHAR(64),
    deleted       SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_ml_dataset_version ON ml_dataset_version (dataset_id, version) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_ml_dataset_version_dataset ON ml_dataset_version (dataset_id);

COMMENT ON TABLE  ml_dataset_version IS '数据集版本（每次上传/从来源刷新产生新版本）';
COMMENT ON COLUMN ml_dataset_version.id IS '主键，自增';
COMMENT ON COLUMN ml_dataset_version.dataset_id IS '所属数据集 ID（ml_dataset.id）';
COMMENT ON COLUMN ml_dataset_version.version IS '版本号，如 v1/v2';
COMMENT ON COLUMN ml_dataset_version.storage_path IS '该版本数据文件路径';
COMMENT ON COLUMN ml_dataset_version.source_config IS '该版本来源配置快照';
COMMENT ON COLUMN ml_dataset_version.row_count IS '行数';
COMMENT ON COLUMN ml_dataset_version.column_count IS '列数';
COMMENT ON COLUMN ml_dataset_version.schema_json IS '列结构 JSON';
COMMENT ON COLUMN ml_dataset_version.change_log IS '版本变更说明';
COMMENT ON COLUMN ml_dataset_version.create_time IS '创建时间';
COMMENT ON COLUMN ml_dataset_version.update_time IS '更新时间';
COMMENT ON COLUMN ml_dataset_version.create_by IS '创建人';
COMMENT ON COLUMN ml_dataset_version.update_by IS '更新人';
COMMENT ON COLUMN ml_dataset_version.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 3. 特征（特征工程 Pipeline 定义与版本）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_feature (
    id              BIGSERIAL PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    description     VARCHAR(512),
    dataset_id      BIGINT,
    target_column   VARCHAR(64),
    feature_columns JSONB,
    pipeline_config JSONB        NOT NULL,
    artifact_path   VARCHAR(512),
    version         INTEGER      NOT NULL DEFAULT 0,
    stats_json      JSONB,
    status          VARCHAR(16)  NOT NULL DEFAULT 'DRAFT',
    create_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by       VARCHAR(64),
    update_by       VARCHAR(64),
    deleted         SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_ml_feature_name ON ml_feature (name) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_ml_feature_dataset ON ml_feature (dataset_id);

COMMENT ON TABLE  ml_feature IS '特征工程定义（Scikit-learn Pipeline：缺失值/异常值/标准化/归一化/编码/选择）';
COMMENT ON COLUMN ml_feature.id IS '主键，自增';
COMMENT ON COLUMN ml_feature.name IS '特征名称（未删除记录内唯一）';
COMMENT ON COLUMN ml_feature.description IS '描述';
COMMENT ON COLUMN ml_feature.dataset_id IS '关联数据集 ID';
COMMENT ON COLUMN ml_feature.target_column IS '目标列（不参与特征变换）';
COMMENT ON COLUMN ml_feature.feature_columns IS '参与特征工程的列 JSON 数组';
COMMENT ON COLUMN ml_feature.pipeline_config IS 'Pipeline 步骤配置 JSON：{steps:[{type,strategy,...}]}';
COMMENT ON COLUMN ml_feature.artifact_path IS '最近一次 fit 保存的 joblib 文件路径';
COMMENT ON COLUMN ml_feature.version IS '特征版本号（每次 fit 递增，历史 joblib 保留）';
COMMENT ON COLUMN ml_feature.stats_json IS '特征统计 JSON';
COMMENT ON COLUMN ml_feature.status IS '状态：DRAFT/FITTED/ERROR';
COMMENT ON COLUMN ml_feature.create_time IS '创建时间';
COMMENT ON COLUMN ml_feature.update_time IS '更新时间';
COMMENT ON COLUMN ml_feature.create_by IS '创建人';
COMMENT ON COLUMN ml_feature.update_by IS '更新人';
COMMENT ON COLUMN ml_feature.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 4. 训练任务（字段覆盖规范 5.4 全部字段）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_training_task (
    id              BIGSERIAL PRIMARY KEY,
    task_id         VARCHAR(64)  NOT NULL,
    task_name       VARCHAR(128) NOT NULL,
    algorithm       VARCHAR(64)  NOT NULL,
    dataset_id      BIGINT       NOT NULL,
    dataset_version VARCHAR(32),
    feature_id      BIGINT,
    target_column   VARCHAR(64),
    feature_columns JSONB,
    parameters      JSONB,
    split_config    JSONB,
    status          VARCHAR(16)  NOT NULL DEFAULT 'PENDING',
    start_time      TIMESTAMPTZ,
    end_time        TIMESTAMPTZ,
    model_path      VARCHAR(512),
    experiment_id   VARCHAR(64),
    run_id          VARCHAR(64),
    model_id        BIGINT,
    metrics         JSONB,
    error_message   TEXT,
    create_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by       VARCHAR(64),
    update_by       VARCHAR(64),
    deleted         SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_ml_training_task_task_id ON ml_training_task (task_id);
CREATE INDEX IF NOT EXISTS idx_ml_training_task_status ON ml_training_task (status);
CREATE INDEX IF NOT EXISTS idx_ml_training_task_dataset ON ml_training_task (dataset_id);
CREATE INDEX IF NOT EXISTS idx_ml_training_task_create_time ON ml_training_task (create_time);

COMMENT ON TABLE  ml_training_task IS '统一训练任务（异步执行，状态机 PENDING/RUNNING/SUCCESS/FAILED/STOPPED）';
COMMENT ON COLUMN ml_training_task.id IS '主键，自增';
COMMENT ON COLUMN ml_training_task.task_id IS '业务任务 ID（UUID，对外暴露）';
COMMENT ON COLUMN ml_training_task.task_name IS '任务名称';
COMMENT ON COLUMN ml_training_task.algorithm IS '算法标识（ml-platform 算法注册表名称）';
COMMENT ON COLUMN ml_training_task.dataset_id IS '数据集 ID';
COMMENT ON COLUMN ml_training_task.dataset_version IS '数据集版本号（空为当前版本）';
COMMENT ON COLUMN ml_training_task.feature_id IS '特征工程 ID（ml_feature.id，可空表示不做特征变换）';
COMMENT ON COLUMN ml_training_task.target_column IS '目标列（无监督算法可空）';
COMMENT ON COLUMN ml_training_task.feature_columns IS '特征列 JSON 数组（空为除目标列外全部）';
COMMENT ON COLUMN ml_training_task.parameters IS '算法超参数 JSON';
COMMENT ON COLUMN ml_training_task.split_config IS '划分配置 JSON：{train,val,test,seed,stratifyColumn}';
COMMENT ON COLUMN ml_training_task.status IS '状态：PENDING/RUNNING/SUCCESS/FAILED/STOPPED';
COMMENT ON COLUMN ml_training_task.start_time IS '训练开始时间';
COMMENT ON COLUMN ml_training_task.end_time IS '训练结束时间';
COMMENT ON COLUMN ml_training_task.model_path IS '模型文件/目录路径（本地或 s3://）';
COMMENT ON COLUMN ml_training_task.experiment_id IS 'MLflow 实验 ID';
COMMENT ON COLUMN ml_training_task.run_id IS 'MLflow Run ID';
COMMENT ON COLUMN ml_training_task.model_id IS '训练成功后注册的模型 ID（ml_model.id）';
COMMENT ON COLUMN ml_training_task.metrics IS '最终评估指标 JSON（val/test）';
COMMENT ON COLUMN ml_training_task.error_message IS '失败/停止原因';
COMMENT ON COLUMN ml_training_task.create_time IS '创建时间';
COMMENT ON COLUMN ml_training_task.update_time IS '更新时间';
COMMENT ON COLUMN ml_training_task.create_by IS '创建人';
COMMENT ON COLUMN ml_training_task.update_by IS '更新人';
COMMENT ON COLUMN ml_training_task.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 5. 训练执行记录（日志与指标落地）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_training_run (
    id            BIGSERIAL PRIMARY KEY,
    task_id       BIGINT      NOT NULL,
    attempt       INTEGER     NOT NULL DEFAULT 1,
    mlflow_run_id VARCHAR(64),
    status        VARCHAR(16) NOT NULL DEFAULT 'RUNNING',
    params        JSONB,
    metrics       JSONB,
    logs          TEXT,
    error_message TEXT,
    start_time    TIMESTAMPTZ,
    end_time      TIMESTAMPTZ,
    duration_ms   BIGINT,
    create_time   TIMESTAMPTZ NOT NULL DEFAULT now(),
    update_time   TIMESTAMPTZ NOT NULL DEFAULT now(),
    create_by     VARCHAR(64),
    update_by     VARCHAR(64),
    deleted       SMALLINT    NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ml_training_run_task ON ml_training_run (task_id);
CREATE INDEX IF NOT EXISTS idx_ml_training_run_status ON ml_training_run (status);
CREATE INDEX IF NOT EXISTS idx_ml_training_run_create_time ON ml_training_run (create_time);

COMMENT ON TABLE  ml_training_run IS '训练执行记录（每次启动一条，日志/指标落库；执行记录保留 90 天后归档）';
COMMENT ON COLUMN ml_training_run.id IS '主键，自增';
COMMENT ON COLUMN ml_training_run.task_id IS '训练任务主键 ID（ml_training_task.id）';
COMMENT ON COLUMN ml_training_run.attempt IS '第几次执行（从 1 开始）';
COMMENT ON COLUMN ml_training_run.mlflow_run_id IS 'MLflow Run ID';
COMMENT ON COLUMN ml_training_run.status IS '执行状态：RUNNING/SUCCESS/FAILED/STOPPED';
COMMENT ON COLUMN ml_training_run.params IS '本次执行参数快照 JSON';
COMMENT ON COLUMN ml_training_run.metrics IS '本次执行指标 JSON';
COMMENT ON COLUMN ml_training_run.logs IS '训练日志全文（按行追加）';
COMMENT ON COLUMN ml_training_run.error_message IS '错误信息';
COMMENT ON COLUMN ml_training_run.start_time IS '开始时间';
COMMENT ON COLUMN ml_training_run.end_time IS '结束时间';
COMMENT ON COLUMN ml_training_run.duration_ms IS '耗时毫秒';
COMMENT ON COLUMN ml_training_run.create_time IS '创建时间';
COMMENT ON COLUMN ml_training_run.update_time IS '更新时间';
COMMENT ON COLUMN ml_training_run.create_by IS '创建人';
COMMENT ON COLUMN ml_training_run.update_by IS '更新人';
COMMENT ON COLUMN ml_training_run.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 6. 模型
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_model (
    id             BIGSERIAL PRIMARY KEY,
    name           VARCHAR(128) NOT NULL,
    description    VARCHAR(512),
    algorithm      VARCHAR(64),
    framework      VARCHAR(16),
    task_type      VARCHAR(32),
    latest_version VARCHAR(32),
    status         VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE',
    tags           JSONB,
    create_time    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by      VARCHAR(64),
    update_by      VARCHAR(64),
    deleted        SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_ml_model_name ON ml_model (name) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_ml_model_framework ON ml_model (framework);
CREATE INDEX IF NOT EXISTS idx_ml_model_create_time ON ml_model (create_time);

COMMENT ON TABLE  ml_model IS '模型（训练成功自动注册或手工注册，版本见 ml_model_version）';
COMMENT ON COLUMN ml_model.id IS '主键，自增';
COMMENT ON COLUMN ml_model.name IS '模型名称（未删除记录内唯一，与 MLflow Registered Model 对应）';
COMMENT ON COLUMN ml_model.description IS '描述';
COMMENT ON COLUMN ml_model.algorithm IS '算法标识';
COMMENT ON COLUMN ml_model.framework IS '框架：sklearn/xgboost/pytorch/spark-ml';
COMMENT ON COLUMN ml_model.task_type IS '任务类型：regression/classification/clustering/anomaly/decomposition/recommendation';
COMMENT ON COLUMN ml_model.latest_version IS '最新版本号';
COMMENT ON COLUMN ml_model.status IS '状态：ACTIVE/ARCHIVED';
COMMENT ON COLUMN ml_model.tags IS '标签 JSON（如 {"case":"sales_forecast"}）';
COMMENT ON COLUMN ml_model.create_time IS '创建时间';
COMMENT ON COLUMN ml_model.update_time IS '更新时间';
COMMENT ON COLUMN ml_model.create_by IS '创建人';
COMMENT ON COLUMN ml_model.update_by IS '更新人';
COMMENT ON COLUMN ml_model.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 7. 模型版本
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_model_version (
    id                   BIGSERIAL PRIMARY KEY,
    model_id             BIGINT      NOT NULL,
    version              VARCHAR(32) NOT NULL,
    mlflow_model_name    VARCHAR(128),
    mlflow_model_version VARCHAR(16),
    mlflow_run_id        VARCHAR(64),
    model_path           VARCHAR(512),
    metrics              JSONB,
    params               JSONB,
    stage                VARCHAR(16) NOT NULL DEFAULT 'NONE',
    description          VARCHAR(512),
    create_time          TIMESTAMPTZ NOT NULL DEFAULT now(),
    update_time          TIMESTAMPTZ NOT NULL DEFAULT now(),
    create_by            VARCHAR(64),
    update_by            VARCHAR(64),
    deleted              SMALLINT    NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_ml_model_version ON ml_model_version (model_id, version) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_ml_model_version_model ON ml_model_version (model_id);
CREATE INDEX IF NOT EXISTS idx_ml_model_version_stage ON ml_model_version (stage);

COMMENT ON TABLE  ml_model_version IS '模型版本（对应 MLflow Model Registry 版本）';
COMMENT ON COLUMN ml_model_version.id IS '主键，自增';
COMMENT ON COLUMN ml_model_version.model_id IS '所属模型 ID（ml_model.id）';
COMMENT ON COLUMN ml_model_version.version IS '版本号，如 v1';
COMMENT ON COLUMN ml_model_version.mlflow_model_name IS 'MLflow Registered Model 名称';
COMMENT ON COLUMN ml_model_version.mlflow_model_version IS 'MLflow 模型版本号';
COMMENT ON COLUMN ml_model_version.mlflow_run_id IS '产出该版本的 MLflow Run ID';
COMMENT ON COLUMN ml_model_version.model_path IS '模型文件/目录路径（本地或 s3://）';
COMMENT ON COLUMN ml_model_version.metrics IS '评估指标 JSON';
COMMENT ON COLUMN ml_model_version.params IS '训练参数 JSON';
COMMENT ON COLUMN ml_model_version.stage IS '阶段：NONE/STAGING/PRODUCTION/ARCHIVED';
COMMENT ON COLUMN ml_model_version.description IS '版本说明';
COMMENT ON COLUMN ml_model_version.create_time IS '创建时间';
COMMENT ON COLUMN ml_model_version.update_time IS '更新时间';
COMMENT ON COLUMN ml_model_version.create_by IS '创建人';
COMMENT ON COLUMN ml_model_version.update_by IS '更新人';
COMMENT ON COLUMN ml_model_version.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 8. 模型部署
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_model_deployment (
    id               BIGSERIAL PRIMARY KEY,
    name             VARCHAR(128) NOT NULL,
    model_id         BIGINT       NOT NULL,
    model_version_id BIGINT       NOT NULL,
    serving_type     VARCHAR(16)  NOT NULL DEFAULT 'ONLINE',
    endpoint_url     VARCHAR(512),
    status           VARCHAR(16)  NOT NULL DEFAULT 'PENDING',
    replicas         INTEGER      NOT NULL DEFAULT 1,
    resource_config  JSONB,
    health_status    VARCHAR(16),
    last_health_time TIMESTAMPTZ,
    started_at       TIMESTAMPTZ,
    stopped_at       TIMESTAMPTZ,
    error_message    TEXT,
    create_time      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by        VARCHAR(64),
    update_by        VARCHAR(64),
    deleted          SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_ml_deployment_name ON ml_model_deployment (name) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_ml_deployment_model ON ml_model_deployment (model_id);
CREATE INDEX IF NOT EXISTS idx_ml_deployment_status ON ml_model_deployment (status);

COMMENT ON TABLE  ml_model_deployment IS '模型部署（指向 model-serving 推理服务，状态 PENDING/RUNNING/STOPPED/FAILED）';
COMMENT ON COLUMN ml_model_deployment.id IS '主键，自增';
COMMENT ON COLUMN ml_model_deployment.name IS '部署名称（未删除记录内唯一）';
COMMENT ON COLUMN ml_model_deployment.model_id IS '模型 ID';
COMMENT ON COLUMN ml_model_deployment.model_version_id IS '模型版本 ID（ml_model_version.id）';
COMMENT ON COLUMN ml_model_deployment.serving_type IS '服务类型：ONLINE/BATCH';
COMMENT ON COLUMN ml_model_deployment.endpoint_url IS '推理端点 URL（model-serving predict 接口）';
COMMENT ON COLUMN ml_model_deployment.status IS '状态：PENDING/RUNNING/STOPPED/FAILED';
COMMENT ON COLUMN ml_model_deployment.replicas IS '副本数（元数据，实际由部署编排控制）';
COMMENT ON COLUMN ml_model_deployment.resource_config IS '资源配置 JSON：{cpu,memory}';
COMMENT ON COLUMN ml_model_deployment.health_status IS '健康状态：HEALTHY/UNHEALTHY/UNKNOWN';
COMMENT ON COLUMN ml_model_deployment.last_health_time IS '最近健康检查时间';
COMMENT ON COLUMN ml_model_deployment.started_at IS '启动时间';
COMMENT ON COLUMN ml_model_deployment.stopped_at IS '停止时间';
COMMENT ON COLUMN ml_model_deployment.error_message IS '错误信息';
COMMENT ON COLUMN ml_model_deployment.create_time IS '创建时间';
COMMENT ON COLUMN ml_model_deployment.update_time IS '更新时间';
COMMENT ON COLUMN ml_model_deployment.create_by IS '创建人';
COMMENT ON COLUMN ml_model_deployment.update_by IS '更新人';
COMMENT ON COLUMN ml_model_deployment.deleted IS '逻辑删除：0 正常 1 删除';

-- ------------------------------------------------------------
-- 9. 推理日志（日志表：不带 deleted/update_by，保留 90 天）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_inference_log (
    id            BIGSERIAL PRIMARY KEY,
    trace_id      VARCHAR(64),
    model_id      BIGINT,
    model_name    VARCHAR(128),
    model_version VARCHAR(32),
    deployment_id BIGINT,
    user_id       VARCHAR(64),
    client_ip     VARCHAR(64),
    request_type  VARCHAR(16)  NOT NULL DEFAULT 'PREDICT',
    batch_size    INTEGER      NOT NULL DEFAULT 1,
    input_json    JSONB,
    output_json   JSONB,
    latency_ms    BIGINT,
    status        VARCHAR(16)  NOT NULL DEFAULT 'SUCCESS',
    error_message TEXT,
    doris_written SMALLINT     NOT NULL DEFAULT 0,
    create_time   TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ml_inference_log_create_time ON ml_inference_log (create_time);
CREATE INDEX IF NOT EXISTS idx_ml_inference_log_model ON ml_inference_log (model_id);
CREATE INDEX IF NOT EXISTS idx_ml_inference_log_trace ON ml_inference_log (trace_id);
CREATE INDEX IF NOT EXISTS idx_ml_inference_log_status ON ml_inference_log (status);

COMMENT ON TABLE  ml_inference_log IS '推理日志（保留周期 90 天，超期由 scripts/migration 归档脚本清理/归档）';
COMMENT ON COLUMN ml_inference_log.id IS '主键，自增';
COMMENT ON COLUMN ml_inference_log.trace_id IS '链路追踪 ID（X-Trace-Id）';
COMMENT ON COLUMN ml_inference_log.model_id IS '模型 ID';
COMMENT ON COLUMN ml_inference_log.model_name IS '模型名称';
COMMENT ON COLUMN ml_inference_log.model_version IS '模型版本号';
COMMENT ON COLUMN ml_inference_log.deployment_id IS '部署 ID（可空）';
COMMENT ON COLUMN ml_inference_log.user_id IS '调用用户 ID（X-User-Id / JWT sub）';
COMMENT ON COLUMN ml_inference_log.client_ip IS '客户端 IP';
COMMENT ON COLUMN ml_inference_log.request_type IS '请求类型：PREDICT/BATCH';
COMMENT ON COLUMN ml_inference_log.batch_size IS '本次请求样本数';
COMMENT ON COLUMN ml_inference_log.input_json IS '输入特征 JSON';
COMMENT ON COLUMN ml_inference_log.output_json IS '预测输出 JSON';
COMMENT ON COLUMN ml_inference_log.latency_ms IS '推理耗时毫秒';
COMMENT ON COLUMN ml_inference_log.status IS '状态：SUCCESS/FAILED';
COMMENT ON COLUMN ml_inference_log.error_message IS '错误信息';
COMMENT ON COLUMN ml_inference_log.doris_written IS '预测结果是否已写入 Doris：0 否 1 是';
COMMENT ON COLUMN ml_inference_log.create_time IS '创建时间（分区/归档依据）';

-- ------------------------------------------------------------
-- 种子数据（仅为示例元数据，明确标注 demo，不冒充真实业务结果）
-- ------------------------------------------------------------
INSERT INTO ml_dataset (name, description, source_type, source_config, file_format, status, current_version, create_by)
SELECT 'demo_sales_orders',
       '示例数据集元数据：销售额预测链路演示用（真实数据由 examples/sales_forecast.py 加载或生成）',
       'PARQUET',
       '{"path": "ml-platform/examples/data/sales_orders.parquet", "demo": true}'::jsonb,
       'parquet', 'INIT', 'v1', 'system'
WHERE NOT EXISTS (SELECT 1 FROM ml_dataset WHERE name = 'demo_sales_orders' AND deleted = 0);

INSERT INTO ml_dataset_version (dataset_id, version, storage_path, change_log, create_by)
SELECT d.id, 'v1', d.storage_path, '初始示例版本（数据文件由示例脚本生成）', 'system'
FROM ml_dataset d
WHERE d.name = 'demo_sales_orders' AND d.deleted = 0
  AND NOT EXISTS (SELECT 1 FROM ml_dataset_version v WHERE v.dataset_id = d.id AND v.version = 'v1' AND v.deleted = 0);

INSERT INTO ml_feature (name, description, dataset_id, target_column, pipeline_config, status, create_by)
SELECT 'demo_sales_features',
       '示例特征工程：销售额预测数值特征（缺失值中位数填充 + IQR 异常值截断 + 标准化）',
       d.id, 'total_amount',
       '{"steps": [{"type": "imputer", "strategy": "median"}, {"type": "outlier", "method": "iqr", "factor": 1.5}, {"type": "scaler"}]}'::jsonb,
       'DRAFT', 'system'
FROM ml_dataset d
WHERE d.name = 'demo_sales_orders' AND d.deleted = 0
  AND NOT EXISTS (SELECT 1 FROM ml_feature f WHERE f.name = 'demo_sales_features' AND f.deleted = 0);
