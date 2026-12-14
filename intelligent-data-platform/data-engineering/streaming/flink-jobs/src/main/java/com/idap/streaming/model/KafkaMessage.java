package com.idap.streaming.model;

/**
 * 携带 Kafka 元数据的消息包装（脏数据记录需要 topic/partition/offset 溯源）。
 */
public class KafkaMessage {

    /** 消息值（UTF-8 字符串） */
    public String value;
    /** 来源 topic */
    public String topic;
    /** 来源分区 */
    public int partition;
    /** 来源 offset */
    public long offset;
    /** Kafka 消息时间戳（毫秒） */
    public long timestamp;

    public KafkaMessage() {
    }
}
