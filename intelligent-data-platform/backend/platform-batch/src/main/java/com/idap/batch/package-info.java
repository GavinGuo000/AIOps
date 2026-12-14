/**
 * Spark 离线计算模块（platform-batch）。
 *
 * <p>职责：de_spark_job CRUD、作业提交/停止/状态/日志。
 * 集成：Spark Standalone REST http://spark-master:6066/v1/submissions/create|status|kill
 * （jar 由共享卷 spark-jobs 提供）。
 * 分层：controller / service / mapper / entity / dto，源码由 backend-business 域填充。
 * API 前缀：/api/v1/batch（契约 §9）。</p>
 */
package com.idap.batch;
