package com.idap.streaming.job;

import com.idap.streaming.function.QualityCheckFunction;
import com.idap.streaming.model.DirtyRecord;
import com.idap.streaming.model.JsonRecord;
import com.idap.streaming.model.KafkaMessage;
import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.quality.QualityRules;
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
import org.apache.flink.streaming.api.functions.sink.DiscardingSink;
import org.apache.flink.table.data.RowData;
import org.apache.flink.table.runtime.typeutils.InternalTypeInfo;
import org.apache.iceberg.flink.TableLoader;
import org.apache.iceberg.flink.sink.FlinkSink;

/**
 * 作业三：实时数据质量检查。
 * 消费 dwd.order_detail，执行空值/主键/金额/时间规则（与 governance/quality/rules.yaml 一致）：
 * - 异常记录写脏数据通道（Kafka dwd.order_detail_dirty + Iceberg dwd.order_detail_dirty）；
 * - 每条规则 pass/fail 指标经 Flink metrics 输出（Prometheus 可抓取）；
 * - ERROR 级规则阻断策略可配置（--quality.error-policy）：
 *   route-dirty（默认，记录级阻断+留存）| fail-job（作业失败，链路级阻断）。
 *   任何策略下异常数据都完整留存，不得无条件丢弃。
 *
 * 提交示例：
 *   flink run -c com.idap.streaming.job.QualityCheckJob idap-flink-jobs-1.0.0.jar \
 *     --kafka.bootstrap kafka:9092 --quality.error-policy route-dirty
 */
public class QualityCheckJob {

    public static void main(String[] args) throws Exception {
        JobConfig cfg = JobConfig.fromArgs(args);
        StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();
        cfg.configureEnvironment(env);

        // ---------- 源：dwd.order_detail ----------
        KafkaSource<KafkaMessage> source = KafkaUtil.messageSource(
                cfg.kafkaBootstrap(), "dwd.order_detail", cfg.groupId("idap-quality-check"));
        SingleOutputStreamOperator<OrderEvent> checked = env
                .fromSource(source, WatermarkStrategy.noWatermarks(), "dwd-order-source")
                .uid("quality-dwd-source")
                .process(new QualityCheckFunction(cfg.qualityErrorPolicy(), QualityRules.defaultRules()))
                .name("quality-check")
                .uid("quality-check");

        DataStream<DirtyRecord> dirty = checked.getSideOutput(QualityCheckFunction.DIRTY_TAG);

        // ---------- 异常记录 -> Kafka 脏数据通道 ----------
        dirty.map(d -> new JsonRecord(
                        d.orderId == null ? null : "{\"order_id\":" + d.orderId + "}",
                        JsonUtil.toJson(d)))
                .returns(JsonRecord.class)
                .sinkTo(KafkaUtil.jsonSink(cfg.kafkaBootstrap(), "dwd.order_detail_dirty"))
                .name("kafka-quality-dirty")
                .uid("kafka-quality-dirty");

        // ---------- 异常记录 -> Iceberg 脏数据表（append 留存） ----------
        TableLoader dirtyLoader = IcebergUtil.tableLoader(cfg, "dwd", "order_detail_dirty");
        DataStream<RowData> dirtyRows = dirty
                .map(RowDataMapper::toDirtyRow)
                .returns(InternalTypeInfo.of(RowDataMapper.DIRTY_ROW_TYPE));
        FlinkSink.forRowData(dirtyRows)
                .tableLoader(dirtyLoader)
                .uidSuffix("iceberg-quality-dirty")
                .append();

        // ---------- 校验通过的记录：仅计数 ----------
        // 数据已由 OdsToDwdJob 落库（Iceberg/Kafka），本作业是旁路检查器，
        // 通过记录计数后丢弃副本属于正常语义；异常记录全部进入脏数据通道，绝不丢弃。
        checked.addSink(new DiscardingSink<OrderEvent>())
                .name("passed-records-counter-sink")
                .uid("passed-records-counter-sink");

        env.execute("QualityCheckJob");
    }
}
