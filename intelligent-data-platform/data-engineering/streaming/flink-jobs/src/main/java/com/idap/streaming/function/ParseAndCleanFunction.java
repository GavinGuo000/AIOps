package com.idap.streaming.function;

import com.idap.streaming.model.DirtyRecord;
import com.idap.streaming.model.KafkaMessage;
import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.util.DebeziumParser;
import com.idap.streaming.util.DirtyDataException;
import com.idap.streaming.util.OrderCleaner;
import com.idap.streaming.util.TimeUtil;
import org.apache.flink.streaming.api.functions.ProcessFunction;
import org.apache.flink.util.Collector;
import org.apache.flink.util.OutputTag;

/**
 * ODS -> DWD 解析清洗算子：
 * 主输出 = 清洗后的 OrderEvent；侧输出 = 脏数据（解析失败/校验失败），
 * 脏数据保留原始报文与来源位点，绝不静默丢弃。
 */
public class ParseAndCleanFunction extends ProcessFunction<KafkaMessage, OrderEvent> {

    /** 脏数据侧输出标签 */
    public static final OutputTag<DirtyRecord> DIRTY_TAG = new OutputTag<DirtyRecord>("dirty-output") {
    };

    @Override
    public void processElement(KafkaMessage msg, Context ctx, Collector<OrderEvent> out) {
        try {
            DebeziumParser.RawChange change = DebeziumParser.parse(msg.value);
            OrderEvent event = OrderCleaner.clean(change, msg.topic, msg.partition, msg.offset);
            out.collect(event);
        } catch (DirtyDataException e) {
            // 清洗校验失败：携带完整脏数据记录
            ctx.output(DIRTY_TAG, e.record);
        } catch (Exception e) {
            // 信封解析失败等异常：同样留存原始报文
            DirtyRecord record = new DirtyRecord(msg.value, "PARSE_ERROR",
                    "Debezium 信封解析失败: " + e.getMessage());
            record.sourceTopic = msg.topic;
            record.sourcePartition = msg.partition;
            record.sourceOffset = msg.offset;
            record.etlTime = TimeUtil.now();
            ctx.output(DIRTY_TAG, record);
        }
    }
}
