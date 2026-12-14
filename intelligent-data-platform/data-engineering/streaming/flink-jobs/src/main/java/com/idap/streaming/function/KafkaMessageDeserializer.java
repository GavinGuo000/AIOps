package com.idap.streaming.function;

import com.idap.streaming.model.KafkaMessage;
import org.apache.flink.api.common.typeinfo.TypeInformation;
import org.apache.flink.connector.kafka.source.reader.deserializer.KafkaRecordDeserializationSchema;
import org.apache.flink.util.Collector;
import org.apache.kafka.clients.consumer.ConsumerRecord;

import java.nio.charset.StandardCharsets;

/**
 * Kafka 反序列化：保留 topic/partition/offset 元数据（脏数据溯源）。
 */
public class KafkaMessageDeserializer implements KafkaRecordDeserializationSchema<KafkaMessage> {

    @Override
    public void deserialize(ConsumerRecord<byte[], byte[]> record, Collector<KafkaMessage> out) {
        KafkaMessage msg = new KafkaMessage();
        msg.value = record.value() == null ? null : new String(record.value(), StandardCharsets.UTF_8);
        msg.topic = record.topic();
        msg.partition = record.partition();
        msg.offset = record.offset();
        msg.timestamp = record.timestamp();
        out.collect(msg);
    }

    @Override
    public TypeInformation<KafkaMessage> getProducedType() {
        return TypeInformation.of(KafkaMessage.class);
    }
}
