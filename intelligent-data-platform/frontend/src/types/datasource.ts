/**
 * 数据工程域核心类型（契约 §9 datasource/ingestion/kafka/streaming/lakehouse/batch/serving/governance/scheduler）
 * 供 frontend-data 代理扩展对应页面与 API 时复用；字段与后端 DTO 对齐（camelCase）。
 */

/** 数据源类型 */
export type DatasourceType = 'MYSQL' | 'POSTGRESQL' | 'DORIS' | 'KAFKA' | 'ICEBERG' | 'OTHER';

/** 数据源（de_datasource） */
export interface Datasource {
  id: number;
  name: string;
  type: DatasourceType;
  host: string;
  port: number;
  databaseName?: string;
  username?: string;
  /** 密码仅写入，不回显 */
  password?: string;
  jdbcUrl?: string;
  /** 状态：1 启用 / 0 禁用（de_datasource.status）；兼容 CONNECTED/DISCONNECTED/UNKNOWN */
  status?: string | number;
  /** JDBC 附加参数（de_datasource.jdbc_params） */
  jdbcParams?: string;
  /** 最近连接测试时间 / 结果（1 成功 0 失败） */
  lastTestTime?: string;
  lastTestResult?: number;
  description?: string;
  createTime?: string;
  updateTime?: string;
}

/** 数据源查询条件 */
export interface DatasourceQuery {
  name?: string;
  type?: DatasourceType;
  status?: number;
}

/** 数据源新增/编辑表单（密码仅写入，编辑留空表示不修改） */
export interface DatasourceForm {
  name: string;
  type: DatasourceType;
  host: string;
  port: number;
  databaseName?: string;
  username?: string;
  password?: string;
  jdbcParams?: string;
  description?: string;
  status?: number;
}

/** 数据源连通测试结果 */
export interface DatasourceTestResult {
  connected: boolean;
  message?: string;
  costMs?: number;
}

/** 库/表/字段元数据 */
export interface DatabaseInfo {
  name: string;
  tableCount?: number;
}
export interface TableInfo {
  name: string;
  database?: string;
  comment?: string;
  rowCount?: number;
}
export interface ColumnInfo {
  name: string;
  type: string;
  nullable?: boolean;
  primaryKey?: boolean;
  comment?: string;
}

/** 采集模式：全量 / CDC 增量 / 全量+增量 */
export type IngestionMode = 'FULL' | 'CDC' | 'FULL_AND_CDC';

/** 数据采集任务（de_data_task） */
export interface IngestionTask {
  id: number;
  name: string;
  datasourceId: number;
  datasourceName?: string;
  sourceDatabase?: string;
  sourceTable: string;
  targetTopic: string;
  mode: IngestionMode;
  /** DRAFT / RUNNING / STOPPED / FAILED（de_data_task.status） */
  status: string;
  flinkJobId?: string;
  /** 任务类型：FULL 全量 / INCREMENT 增量 / FULL_INCREMENT 全量+增量 */
  taskType?: string;
  parallelism?: number;
  checkpointIntervalMs?: number;
  /** CDC 启动模式：initial/latest-offset/earliest-offset/specific-offset */
  startupMode?: string;
  configJson?: string;
  lastError?: string;
  startedTime?: string;
  stoppedTime?: string;
  description?: string;
  createTime?: string;
  updateTime?: string;
}

/** Kafka Topic */
export interface KafkaTopic {
  name: string;
  partitions: number;
  replicationFactor: number;
  /** 消息总量（可选） */
  messageCount?: number;
  configs?: Record<string, string>;
  /** 登记字段（de_kafka_topic，运行时以 AdminClient 为准） */
  topicName?: string;
  cleanupPolicy?: string;
  retentionMs?: number;
  description?: string;
  status?: number;
}

/** Kafka 分区信息 */
export interface KafkaPartition {
  partition: number;
  leader?: number;
  replicas?: number[];
  isr?: number[];
  beginningOffset?: number;
  endOffset?: number;
}

/** Kafka 消费组 */
export interface KafkaConsumerGroup {
  groupId: string;
  topic?: string;
  state?: string;
  members?: number;
  lag?: number;
}

/** Kafka 消息抽样 */
export interface KafkaMessage {
  topic?: string;
  partition: number;
  offset: number;
  key?: string;
  value?: string;
  timestamp?: number;
}

/** Flink 实时作业（de_flink_job） */
export interface StreamingJob {
  id: number;
  name: string;
  /** SQL 作业内容（与 jarPath 二选一） */
  sql?: string;
  jarPath?: string;
  entryClass?: string;
  parallelism?: number;
  /** CREATED / SUBMITTED / RUNNING / STOPPED / FAILED / FINISHED */
  status: string;
  flinkJobId?: string;
  savepointPath?: string;
  /** 作业类型：JAR/SQL/CDC（de_flink_job.job_type） */
  jobType?: string;
  checkpointIntervalMs?: number;
  /** 作业参数 JSON（Kafka/Iceberg/Doris 连接与业务参数） */
  jobConfig?: string;
  submitTime?: string;
  endTime?: string;
  lastError?: string;
  description?: string;
  createTime?: string;
  updateTime?: string;
}

/** Flink 集群概览（/streaming/flink/overview） */
export interface FlinkClusterOverview {
  connected: boolean;
  taskManagers?: number;
  slotsTotal?: number;
  slotsAvailable?: number;
  jobsRunning?: number;
  jobsFinished?: number;
  jobsFailed?: number;
  flinkVersion?: string;
}

/** Iceberg Catalog（de_iceberg_catalog） */
export interface IcebergCatalog {
  id: number;
  name: string;
  /** Catalog 类型：JDBC/HADOOP/HIVE（契约固定 JDBC，兼容小写） */
  type: string;
  uri?: string;
  warehouse?: string;
  /** S3 兼容端点（MINIO_ENDPOINT） */
  s3Endpoint?: string;
  properties?: Record<string, string>;
  status?: number;
  description?: string;
  createTime?: string;
  updateTime?: string;
}

/** Iceberg 表（de_iceberg_table） */
export interface IcebergTable {
  id: number;
  catalogId: number;
  catalogName?: string;
  database: string;
  name: string;
  location?: string;
  schema?: ColumnInfo[];
  partitions?: string[];
  snapshots?: IcebergSnapshot[];
  recordCount?: number;
  /** 登记字段（de_iceberg_table，运行时以 Iceberg API 为准） */
  tableName?: string;
  /** 数仓分层：ODS/DWD/DIM/DWS/ADS */
  layer?: string;
  partitionSpec?: string;
  primaryKeys?: string;
  formatVersion?: number;
  currentSnapshotId?: number;
  description?: string;
  status?: number;
  createTime?: string;
  updateTime?: string;
}

/** Iceberg 快照 */
export interface IcebergSnapshot {
  snapshotId: number;
  parentId?: number;
  timestampMs?: number;
  operation?: string;
  summary?: Record<string, string>;
}

/** Spark 离线作业（de_spark_job） */
export interface BatchJob {
  id: number;
  name: string;
  /** 作业类型：JAR/SQL（de_spark_job.job_type） */
  jobType?: string;
  jarPath?: string;
  mainClass?: string;
  args?: string;
  /** Spark SQL 文本（SQL 类型作业） */
  sparkSql?: string;
  driverMemory?: string;
  executorMemory?: string;
  executorCores?: number;
  numExecutors?: number;
  /** CREATED / SUBMITTED / RUNNING / STOPPED / FAILED / FINISHED */
  status: string;
  sparkAppId?: string;
  /** Spark REST 提交 ID（create 返回，status/kill 用） */
  sparkSubmissionId?: string;
  configJson?: string;
  submitTime?: string;
  endTime?: string;
  lastError?: string;
  description?: string;
  createTime?: string;
  updateTime?: string;
}

/** Doris 查询请求（契约 §8：强制 SELECT + LIMIT + 超时） */
export interface DorisQueryRequest {
  sql: string;
  database?: string;
  limit?: number;
  timeoutSeconds?: number;
}

/** 查询结果（列 + 行） */
export interface QueryResult {
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  costMs?: number;
}

/** 查询历史 */
export interface QueryHistory {
  id: number;
  sql: string;
  database?: string;
  username?: string;
  status?: string;
  rowCount?: number;
  costMs?: number;
  createTime?: string;
}

/** 质量规则类型（契约 §11） */
export type QualityRuleType =
  | 'NOT_NULL'
  | 'UNIQUE'
  | 'GREATER_THAN'
  | 'LESS_THAN'
  | 'RANGE'
  | 'REGEX'
  | 'TIMELINESS';

/** 数据质量规则（de_quality_rule） */
export interface QualityRule {
  id: number;
  name: string;
  database?: string;
  tableName: string;
  columnName?: string;
  ruleType: QualityRuleType;
  /** 规则表达式/阈值，如 RANGE 的 [min,max]、REGEX 的正则 */
  expression?: string;
  /** ERROR 阻断下游 / WARN 记录告警 */
  severity: 'ERROR' | 'WARN';
  status?: string;
  /** 目标类型：DORIS/ICEBERG/KAFKA/MYSQL（de_quality_rule.target_type） */
  targetType?: string;
  catalogId?: number;
  datasourceId?: number;
  /** 目标库名（de_quality_rule.database_name，Java 实体 camelCase 直出） */
  databaseName?: string;
  /** 规则参数（阈值/区间/正则/时效分钟数） */
  ruleExpression?: string;
  /** 是否启用：1 启用 0 停用 */
  enabled?: number;
  description?: string;
  createTime?: string;
}

/** 质量执行结果（de_quality_result） */
export interface QualityResult {
  id: number;
  ruleId: number;
  ruleName?: string;
  tableName?: string;
  passed: boolean;
  totalCount?: number;
  failedCount?: number;
  detail?: string;
  executeTime?: string;
  /** 登记字段（de_quality_result） */
  targetTable?: string;
  /** 目标库名（部分后端返回 库.表 拆分字段） */
  databaseName?: string;
  checkTime?: string;
  passCount?: number;
  failCount?: number;
  /** 通过率（百分比） */
  passRate?: number;
  /** 结果：PASS/FAIL/WARN */
  status?: string;
  detailJson?: string;
}

/** 血缘记录（de_lineage，契约 §11） */
export interface LineageRecord {
  id?: number;
  sourceType: string;
  sourceName: string;
  targetType: string;
  targetName: string;
  jobName?: string;
  /** 作业类型：CDC/FLINK/SPARK/STREAM_LOAD */
  jobType?: string;
  description?: string;
}

/** 血缘图（节点 + 边，供 reactflow 渲染） */
export interface LineageGraph {
  nodes: { id: string; type: string; name: string }[];
  edges: { source: string; target: string; jobName?: string }[];
}

/** 调度任务（DolphinScheduler 代理） */
export interface SchedulerTask {
  id: number;
  name: string;
  cron: string;
  jobType?: string;
  /** 调度目标，如 Spark 作业 ID / Flink 作业 ID */
  target?: string;
  status?: string;
  lastTriggerTime?: string;
  description?: string;
  createTime?: string;
}

/** 调度器连接状态（DOLPHINSCHEDULER_BASE_URL 未配置时 connected=false） */
export interface SchedulerStatus {
  connected: boolean;
  version?: string;
  taskCount?: number;
  message?: string;
}

/* ---------------- 数据工程域共享类型 ---------------- */

/** 作业日志条目：后端可能返回字符串行或对象，页面统一规范化展示 */
export type JobLog = string | { timestamp?: string; level?: string; message?: string; content?: string };

/** 作业运行时状态（GET /{id}/status） */
export interface JobStatusInfo {
  status: string;
  flinkJobId?: string;
  sparkAppId?: string;
  sparkSubmissionId?: string;
  lastError?: string;
  message?: string;
}

/** 提交/启动/停止操作结果 */
export interface JobActionResult {
  status?: string;
  flinkJobId?: string;
  sparkSubmissionId?: string;
  message?: string;
}
