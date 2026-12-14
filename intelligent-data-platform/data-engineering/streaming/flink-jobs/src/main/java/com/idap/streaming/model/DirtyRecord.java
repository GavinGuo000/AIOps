package com.idap.streaming.model;

/**
 * 脏数据记录（契约 §11：脏数据进 dwd.order_detail_dirty，Kafka + Iceberg 双通道，
 * 不得无条件丢弃）。字段与 Iceberg dwd.order_detail_dirty 表一一对应。
 */
public class DirtyRecord {

    /** 原始 Kafka 消息报文 */
    public String raw;
    /** 错误类型：PARSE_ERROR / VALIDATION_ERROR / QUALITY_ERROR */
    public String errorType;
    /** 错误详情（命中规则与原因） */
    public String errorMessage;
    /** 订单ID（可解析时填写，否则为 null） */
    public Long orderId;
    /** 来源 Kafka topic */
    public String sourceTopic;
    /** 来源分区 */
    public int sourcePartition;
    /** 来源 offset */
    public long sourceOffset;
    /** 事件时间（可解析时填写，ISO-8601 字符串） */
    public String eventTime;
    /** 记录时间（ISO-8601 字符串） */
    public String etlTime;

    public DirtyRecord() {
    }

    public DirtyRecord(String raw, String errorType, String errorMessage) {
        this.raw = raw;
        this.errorType = errorType;
        this.errorMessage = errorMessage;
    }
}
