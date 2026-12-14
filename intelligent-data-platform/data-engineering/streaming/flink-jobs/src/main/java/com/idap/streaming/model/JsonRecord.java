package com.idap.streaming.model;

/**
 * Kafka 生产记录（key + value 均为字符串）。
 * key 约定为主键 JSON（如 {"order_id":1001}），value 为事件 JSON。
 */
public class JsonRecord {

    /** 消息 key（可为 null） */
    public String key;
    /** 消息值（JSON 字符串） */
    public String value;

    public JsonRecord() {
    }

    public JsonRecord(String key, String value) {
        this.key = key;
        this.value = value;
    }
}
