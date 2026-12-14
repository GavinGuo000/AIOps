/**
 * 数据采集模块（platform-ingestion）。
 *
 * <p>职责：Flink CDC 采集任务（de_data_task）管理与 Kafka 消息管理
 * （AdminClient：topic CRUD/partition/consumer-group/lag/消息抽样）。
 * 分层：controller / service / mapper / entity / dto，源码由 backend-business 域填充。
 * API 前缀：/api/v1/ingestion、/api/v1/kafka（契约 §9）。</p>
 */
package com.idap.ingestion;
