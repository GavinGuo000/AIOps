/**
 * Spark 离线计算类型（契约 §9 batch，字段对齐 de_spark_job）
 */

/** Spark 作业查询条件 */
export interface BatchJobQuery {
  name?: string;
  status?: string;
  jobType?: string;
}

/** Spark 作业新增/编辑表单 */
export interface BatchJobForm {
  name: string;
  /** JAR/SQL */
  jobType: 'JAR' | 'SQL';
  /** 共享卷 spark-jobs 路径，如 /opt/spark-jobs/idap-spark-jobs-1.0.0.jar */
  jarPath?: string;
  mainClass?: string;
  /** Spark SQL 文本（jobType=SQL 时） */
  sparkSql?: string;
  /** 应用参数（JSON 数组或空格分隔） */
  appArgs?: string;
  driverMemory?: string;
  executorMemory?: string;
  executorCores?: number;
  numExecutors?: number;
  /** 扩展配置 JSON（Iceberg catalog、Doris Stream Load 等） */
  configJson?: string;
  description?: string;
}