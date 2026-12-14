package com.idap.streaming.util;

import com.idap.streaming.function.KafkaMessageDeserializer;
import com.idap.streaming.model.JsonRecord;
import com.idap.streaming.model.KafkaMessage;
import org.apache.flink.api.common.serialization.SerializationSchema;
import org.apache.flink.api.common.serialization.SimpleStringSchema;
import org.apache.flink.connector.kafka.sink.KafkaRecordSerializationSchema;
import org.apache.flink.connector.kafka.sink.KafkaSink;
import org.apache.flink.connector.kafka.source.KafkaSource;
import org.apache.flink.connector.kafka.source.enumerator.initializer.OffsetsInitializer;
import org.apache.flink.connector.base.DeliveryGuarantee;

import java.nio.charset.StandardCharsets;

/**
 * Kafka Source/Sink 构建工具（flink-sql-connector-kafka 3.1.0-1.18）。
 * 交付语义：DWD/DWS 事件 sink 使用 AT_LEAST_ONCE（低延迟），
 * 下游 Iceberg 主键 upsert / Doris Unique Key 幂等兜底，最终结果不重不丢；
 * ODS 采集链路（flink-cdc SQL）使用 exactly-once 事务写，见 ingestion/flink-cdc/README。
 */
public final class KafkaUtil {

    private KafkaUtil() {
    }

    /** 带元数据的消息源（脏数据溯源需要 topic/partition/offset） */
    public static KafkaSource<KafkaMessage> messageSource(String bootstrap, String topic, String groupId) {
        return KafkaSource.<KafkaMessage>builder()
                .setBootstrapServers(bootstrap)
                .setTopics(topic)
                .setGroupId(groupId)
                .setStartingOffsets(OffsetsInitializer.earliest())
                .setDeserializer(new KafkaMessageDeserializer())
                .build();
    }

    /** 纯字符串消息源 */
    public static KafkaSource<String> stringSource(String bootstrap, String topic, String groupId) {
        return KafkaSource.<String>builder()
                .setBootstrapServers(bootstrap)
                .setTopics(topic)
                .setGroupId(groupId)
                .setStartingOffsets(OffsetsInitializer.earliest())
                .setValueOnlyDeserializer(new SimpleStringSchema())
                .build();
    }

    /** JSON 记录 sink（key=主键 JSON，value=事件 JSON），AT_LEAST_ONCE + 下游幂等 */
    public static KafkaSink<JsonRecord> jsonSink(String bootstrap, String topic) {
        return KafkaSink.<JsonRecord>builder()
                .setBootstrapServers(bootstrap)
                .setRecordSerializer(KafkaRecordSerializationSchema.<JsonRecord>builder()
                        .setTopic(topic)
                        .setKeySerializationSchema((SerializationSchema<JsonRecord>) r ->
                                r.key == null ? null : r.key.getBytes(StandardCharsets.UTF_8))
                        .setValueSerializationSchema((SerializationSchema<JsonRecord>) r ->
                                r.value.getBytes(StandardCharsets.UTF_8))
                        .build())
                .setDeliveryGuarantee(DeliveryGuarantee.AT_LEAST_ONCE)
                .build();
    }
}
