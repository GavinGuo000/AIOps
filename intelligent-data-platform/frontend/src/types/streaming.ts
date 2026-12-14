/**
 * Flink 实时计算类型（契约 §9 streaming，字段对齐 de_flink_job）
 */

/** Flink 作业查询条件 */
export interface StreamingJobQuery {
  name?: string;
  status?: string;
  jobType?: string;
}

/** Flink 作业新增/编辑表单（jar/主类/参数） */
export interface StreamingJobForm {
  name: string;
  /** JAR/SQL/CDC */
  jobType: 'JAR' | 'SQL' | 'CDC';
  /** 共享卷 flink-jobs 路径，如 /opt/flink-jobs/idap-flink-jobs-1.0.0.jar */
  jarPath?: string;
  entryClass?: string;
  /** SQL 作业内容（jobType=SQL 时） */
  sql?: string;
  parallelism?: number;
  checkpointIntervalMs?: number;
  /** Savepoint/Checkpoint 恢复路径 */
  savepointPath?: string;
  /** 作业参数 JSON */
  jobConfig?: string;
  description?: string;
}