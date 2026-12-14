package com.idap.streaming.job;

import com.idap.streaming.function.ParseAndCleanFunction;
import com.idap.streaming.model.DirtyRecord;
import com.idap.streaming.model.JsonRecord;
import com.idap.streaming.model.KafkaMessage;
import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.util.IcebergUtil;
import com.idap.streaming.util.JobConfig;
import com.idap.streaming.util.JsonUtil;
import com.idap.streaming.util.KafkaUtil;
import com.idap.streaming.util.RowDataMapper;
import org.apache.flink.api.common.eventtime.WatermarkStrategy;
import org.apache.flink.connector.kafka.source.KafkaSource;
import org.apache.flink.streaming.api.datastream.DataStream;
import org.apache.flink.streaming.api.datastream.SingleOutputStreamOperator;
import org.apache.flink.streaming.api.environment.StreamExecutionEnvironment;
import org.apache.flink.table.data.RowData;
import org.apache.flink.table.runtime.typeutils.InternalTypeInfo;
import org.apache.iceberg.flink.TableLoader;
import org.apache.iceberg.flink.sink.FlinkSink;

import java.util.Collections;

/**
 * 作业一：ODS -> DWD。
 * 消费 ods.orders（Debezium JSON 信封），解析 c/u/d/r，字段清洗/类型转换：
 * - 正常数据：upsert 写 Iceberg dwd.order_detail（equality delete），
 *   并发布扁平 DWD 事件到 Kafka dwd.order_detail（含 op 字段）；
 * - 脏数据：侧输出写 Kafka dwd.order_detail_dirty + Iceberg dwd.order_detail_dirty，
 *   保留原始报文与来源位点，不得无条件丢弃。
 *
 * 提交示例（Flink REST 或命令行）：
 *   flink run -c com.idap.streaming.job.OdsToDwdJob idap-flink-jobs-1.0.0.jar \
 *     --kafka.bootstrap kafka:9092 --checkpoint.interval.ms 30000
 */
public class OdsToDwdJob {

    public static void main(String[] args) throws Exception {
        JobConfig cfg = JobConfig.fromArgs(args);
        StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();
        cfg.configureEnvironment(env);

        // ---------- 源：ods.orders ----------
        KafkaSource<KafkaMessage> source = KafkaUtil.messageSource(
                cfg.kafkaBootstrap(), "ods.orders", cfg.groupId("idap-ods-to-dwd"));
        SingleOutputStreamOperator<OrderEvent> parsed = env
                .fromSource(source, WatermarkStrategy.noWatermarks(), "ods-orders-source")
                .uid("ods-orders-source")
                .process(new ParseAndCleanFunction())
                .name("parse-and-clean")
                .uid("parse-and-clean");

        DataStream<DirtyRecord> dirty = parsed.getSideOutput(ParseAndCleanFunction.DIRTY_TAG);

        // ---------- 正常数据 -> Kafka dwd.order_detail（扁平事件，key=主键 JSON） ----------
        parsed.map(e -> new JsonRecord("{\"order_id\":" + e.orderId + "}", JsonUtil.toJson(e)))
                .returns(JsonRecord.class)
                .sinkTo(KafkaUtil.jsonSink(cfg.kafkaBootstrap(), "dwd.order_detail"))
                .name("kafka-dwd-order-detail")
                .uid("kafka-dwd-order-detail");

        // ---------- 正常数据 -> Iceberg dwd.order_detail（主键 upsert） ----------
        // op=d 映射 RowKind.DELETE，由 upsert sink 生成 equality delete 物理删除
        TableLoader orderLoader = IcebergUtil.tableLoader(cfg, "dwd", "order_detail");
        DataStream<RowData> orderRows = parsed
                .map(RowDataMapper::toOrderRow)
                .returns(InternalTypeInfo.of(RowDataMapper.ORDER_ROW_TYPE));
        FlinkSink.forRowData(orderRows)
                .tableLoader(orderLoader)
                .upsert(true)
                .equalityFieldColumns(Collections.singletonList("order_id"))
                .uidSuffix("iceberg-dwd-order-detail")
                .append();

        // ---------- 脏数据 -> Kafka dwd.order_detail_dirty ----------
        dirty.map(d -> new JsonRecord(
                        d.orderId == null ? null : "{\"order_id\":" + d.orderId + "}",
                        JsonUtil.toJson(d)))
                .returns(JsonRecord.class)
                .sinkTo(KafkaUtil.jsonSink(cfg.kafkaBootstrap(), "dwd.order_detail_dirty"))
                .name("kafka-dwd-dirty")
                .uid("kafka-dwd-dirty");

        // ---------- 脏数据 -> Iceberg dwd.order_detail_dirty（append 留存） ----------
        TableLoader dirtyLoader = IcebergUtil.tableLoader(cfg, "dwd", "order_detail_dirty");
        DataStream<RowData> dirtyRows = dirty
                .map(RowDataMapper::toDirtyRow)
                .returns(InternalTypeInfo.of(RowDataMapper.DIRTY_ROW_TYPE));
        FlinkSink.forRowData(dirtyRows)
                .tableLoader(dirtyLoader)
                .uidSuffix("iceberg-dwd-dirty")
                .append();

        env.execute("OdsToDwdJob");
    }
}
