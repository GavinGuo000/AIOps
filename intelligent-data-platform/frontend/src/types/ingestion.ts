/**
 * 数据采集 / Kafka 管理类型（契约 §9 ingestion/kafka，字段对齐 de_data_task/de_kafka_topic）
 */

/** 采集任务查询条件 */
export interface IngestionTaskQuery {
  name?: string;
  status?: string;
  datasourceId?: number;
  targetTopic?: string;
}

/** 采集任务新增/编辑表单（CDC 参数对齐 de_data_task） */
export interface IngestionTaskForm {
  name: string;
  datasourceId: number;
  sourceDatabase: string;
  sourceTable: string;
  targetTopic: string;
  /** FULL 全量 / INCREMENT 增量 / FULL_INCREMENT 全量+增量 */
  taskType: 'FULL' | 'INCREMENT' | 'FULL_INCREMENT';
  parallelism?: number;
  checkpointIntervalMs?: number;
  /** initial/latest-offset/earliest-offset/specific-offset */
  startupMode?: string;
  /** 扩展配置 JSON（server-id、分块大小等） */
  configJson?: string;
  description?: string;
}

/** Kafka Topic 创建表单 */
export interface KafkaTopicForm {
  name: string;
  partitions: number;
  replicationFactor: number;
  /** delete/compact */
  cleanupPolicy?: string;
  /** 保留时长（毫秒，默认 7 天） */
  retentionMs?: number;
  description?: string;
}

/** 消费积压：分区级明细 */
export interface KafkaLagPartition {
  partition: number;
  currentOffset?: number;
  endOffset?: number;
  lag?: number;
}

/** 消费积压汇总（GET /kafka/lag?topic=&group=） */
export interface KafkaLag {
  topic?: string;
  group?: string;
  totalLag?: number;
  partitions?: KafkaLagPartition[];
}