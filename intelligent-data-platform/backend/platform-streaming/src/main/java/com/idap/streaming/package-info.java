/**
 * Flink 实时计算模块（platform-streaming）。
 *
 * <p>职责：de_flink_job CRUD、作业提交/停止/状态/日志、Flink 集群概览。
 * 集成：Flink REST http://flink-jobmanager:8081（jar 由共享卷 flink-jobs 提供）。
 * 分层：controller / service / mapper / entity / dto，源码由 backend-business 域填充。
 * API 前缀：/api/v1/streaming（契约 §9）。</p>
 */
package com.idap.streaming;
