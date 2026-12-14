/**
 * Kafka 管理 API（契约 §9 kafka：AdminClient 实时查询）
 * topics CRUD / partitions / consumer-groups / lag / messages
 */
import { get, post, del } from './client';
import type {
  KafkaConsumerGroup,
  KafkaMessage,
  KafkaPartition,
  KafkaTopic,
} from '@/types/datasource';
import type { KafkaLag, KafkaTopicForm } from '@/types/ingestion';

/** Topic 列表（运行时以 AdminClient 为准） */
export function listTopics(params?: { name?: string }): Promise<KafkaTopic[]> {
  return get<KafkaTopic[]>('/kafka/topics', params as Record<string, unknown>);
}

/** 创建 Topic */
export function createTopic(data: KafkaTopicForm): Promise<KafkaTopic> {
  return post<KafkaTopic>('/kafka/topics', data);
}

/** 删除 Topic（名称含 . 等字符，需编码） */
export function deleteTopic(name: string): Promise<void> {
  return del<void>(`/kafka/topics/${encodeURIComponent(name)}`);
}

/** 分区信息 */
export function getPartitions(name: string): Promise<KafkaPartition[]> {
  return get<KafkaPartition[]>(`/kafka/topics/${encodeURIComponent(name)}/partitions`);
}

/** 消费组列表 */
export function listConsumerGroups(): Promise<KafkaConsumerGroup[]> {
  return get<KafkaConsumerGroup[]>('/kafka/consumer-groups');
}

/** 消息积压（lag） */
export function getLag(topic: string, group: string): Promise<KafkaLag> {
  return get<KafkaLag>('/kafka/lag', { topic, group });
}

/** 消息抽样 */
export function getMessages(topic: string, limit = 10): Promise<KafkaMessage[]> {
  return get<KafkaMessage[]>('/kafka/messages', { topic, limit });
}