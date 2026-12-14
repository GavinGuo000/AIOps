package com.idap.streaming.job;

import com.idap.streaming.function.DailyProductAccumulator;
import com.idap.streaming.function.DailyUserAccumulator;
import com.idap.streaming.function.SalesAggregateFunction;
import com.idap.streaming.function.SalesWindowFunction;
import com.idap.streaming.model.DailySales;
import com.idap.streaming.model.DirtyRecord;
import com.idap.streaming.model.JsonRecord;
import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.model.SalesSummary;
import com.idap.streaming.model.UserDailySummary;
import com.idap.streaming.util.JobConfig;
import com.idap.streaming.util.JsonUtil;
import com.idap.streaming.util.KafkaUtil;
import com.idap.streaming.util.TimeUtil;
import org.apache.flink.api.common.eventtime.WatermarkStrategy;
import org.apache.flink.connector.jdbc.JdbcConnectionOptions;
import org.apache.flink.connector.jdbc.JdbcExecutionOptions;
import org.apache.flink.connector.jdbc.JdbcSink;
import org.apache.flink.connector.kafka.source.KafkaSource;
import org.apache.flink.streaming.api.datastream.DataStream;
import org.apache.flink.streaming.api.datastream.SingleOutputStreamOperator;
import org.apache.flink.streaming.api.environment.StreamExecutionEnvironment;
import org.apache.flink.streaming.api.functions.ProcessFunction;
import org.apache.flink.streaming.api.windowing.assigners.TumblingEventTimeWindows;
import org.apache.flink.streaming.api.windowing.time.Time;
import org.apache.flink.util.Collector;
import org.apache.flink.util.OutputTag;

import java.time.Duration;
import java.time.LocalDateTime;

/**
 * 作业二：DWD -> DWS。
 * 消费 dwd.order_detail，event-time + Watermark（允许乱序 10s），
 * 1 分钟滚动窗口按 product_id + user_id 聚合 order_count/total_amount/avg_amount：
 * - 发布 Kafka dws.sales_summary（分钟窗口结果）；
 * - 分钟结果按 product_id + stat_date 累计（状态 TTL 2 天），
 *   JDBC upsert 写 Doris ads_product_sales（Unique Key 幂等覆盖）；
 * - 按 user_id + stat_date 累计发布 Kafka dws.order_summary。
 * DELETE 事件（op=d）不参与销售聚合。
 *
 * 提交示例：
 *   flink run -c com.idap.streaming.job.DwdToDwsJob idap-flink-jobs-1.0.0.jar \
 *     --kafka.bootstrap kafka:9092 --doris.url "jdbc:mysql://doris-fe:9030/ads"
 */
public class DwdToDwsJob {

    /** DWD 事件解析失败侧输出 */
    public static final OutputTag<DirtyRecord> DIRTY_TAG = new OutputTag<DirtyRecord>("dwd-parse-dirty") {
    };

    public static void main(String[] args) throws Exception {
        JobConfig cfg = JobConfig.fromArgs(args);
        StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();
        cfg.configureEnvironment(env);

        // ---------- 源：dwd.order_detail（扁平 JSON 事件） ----------
        KafkaSource<String> source = KafkaUtil.stringSource(
                cfg.kafkaBootstrap(), "dwd.order_detail", cfg.groupId("idap-dwd-to-dws"));
        SingleOutputStreamOperator<OrderEvent> events = env
                .fromSource(source, WatermarkStrategy.noWatermarks(), "dwd-order-source")
                .uid("dwd-order-source")
                .process(new ProcessFunction<String, OrderEvent>() {
                    @Override
                    public void processElement(String value, Context ctx, Collector<OrderEvent> out) {
                        try {
                            OrderEvent e = JsonUtil.fromJson(value, OrderEvent.class);
                            out.collect(e);
                        } catch (Exception ex) {
                            DirtyRecord record = new DirtyRecord(value, "PARSE_ERROR",
                                    "DWD 事件解析失败: " + ex.getMessage());
                            record.sourceTopic = "dwd.order_detail";
                            record.etlTime = TimeUtil.now();
                            ctx.output(DIRTY_TAG, record);
                        }
                    }
                })
                .name("parse-dwd-event")
                .uid("parse-dwd-event")
                // DELETE 事件不参与销售聚合
                .filter(e -> !"d".equals(e.op))
                .name("filter-delete")
                .uid("filter-delete");

        // 解析失败兜底：写脏数据 Kafka 通道（不丢弃）
        events.getSideOutput(DIRTY_TAG)
                .map(d -> new JsonRecord(null, JsonUtil.toJson(d)))
                .returns(JsonRecord.class)
                .sinkTo(KafkaUtil.jsonSink(cfg.kafkaBootstrap(), "dwd.order_detail_dirty"))
                .name("kafka-dwd-parse-dirty")
                .uid("kafka-dwd-parse-dirty");

        // ---------- event-time + Watermark（乱序 10s） ----------
        DataStream<OrderEvent> timed = events.assignTimestampsAndWatermarks(
                WatermarkStrategy.<OrderEvent>forBoundedOutOfOrderness(Duration.ofSeconds(10))
                        .withTimestampAssigner((e, ts) -> e.createTimeMillis())
                        .withIdleness(Duration.ofSeconds(60)));

        // ---------- 1 分钟滚动窗口：product_id + user_id ----------
        SingleOutputStreamOperator<SalesSummary> summaries = timed
                .keyBy(e -> e.productId + "|" + e.userId)
                .window(TumblingEventTimeWindows.of(Time.minutes(1)))
                .aggregate(new SalesAggregateFunction(), new SalesWindowFunction())
                .name("minute-sales-window")
                .uid("minute-sales-window");

        // ---------- 发布 Kafka dws.sales_summary ----------
        summaries.map(s -> new JsonRecord("{\"product_id\":" + s.productId + "}", JsonUtil.toJson(s)))
                .returns(JsonRecord.class)
                .sinkTo(KafkaUtil.jsonSink(cfg.kafkaBootstrap(), "dws.sales_summary"))
                .name("kafka-dws-sales-summary")
                .uid("kafka-dws-sales-summary");

        // ---------- 商品日累计 -> Doris ads_product_sales（JDBC，Unique Key 幂等） ----------
        SingleOutputStreamOperator<DailySales> daily = summaries
                .keyBy(s -> s.productId + "|" + TimeUtil.statDateOf(s.windowStart))
                .process(new DailyProductAccumulator())
                .name("daily-product-accum")
                .uid("daily-product-accum");

        daily.addSink(JdbcSink.sink(
                // Doris Unique Key 模型：相同主键 INSERT 即覆盖更新（幂等 upsert）
                "INSERT INTO ads_product_sales (product_id, stat_date, order_count, total_amount, avg_amount, update_time) "
                        + "VALUES (?, ?, ?, ?, ?, ?)",
                (ps, d) -> {
                    ps.setLong(1, d.productId);
                    ps.setDate(2, java.sql.Date.valueOf(d.statDate));
                    ps.setLong(3, d.orderCount);
                    ps.setBigDecimal(4, d.totalAmount);
                    ps.setBigDecimal(5, d.avgAmount);
                    ps.setTimestamp(6, java.sql.Timestamp.valueOf(
                            LocalDateTime.parse(d.updateTime, TimeUtil.ISO_LOCAL)));
                },
                JdbcExecutionOptions.builder()
                        .withBatchSize(200)
                        .withBatchIntervalMs(1000)
                        .withMaxRetries(3)
                        .build(),
                new JdbcConnectionOptions.JdbcConnectionOptionsBuilder()
                        .withUrl(cfg.dorisUrl())
                        .withDriverName("com.mysql.cj.jdbc.Driver")
                        .withUsername(cfg.dorisUser())
                        .withPassword(cfg.dorisPassword())
                        .build()))
                .name("doris-ads-product-sales")
                .uid("doris-ads-product-sales");

        // ---------- 用户日累计 -> Kafka dws.order_summary ----------
        SingleOutputStreamOperator<UserDailySummary> userDaily = summaries
                .keyBy(s -> s.userId + "|" + TimeUtil.statDateOf(s.windowStart))
                .process(new DailyUserAccumulator())
                .name("daily-user-accum")
                .uid("daily-user-accum");
        userDaily.map(u -> new JsonRecord("{\"user_id\":\"" + u.userId + "\"}", JsonUtil.toJson(u)))
                .returns(JsonRecord.class)
                .sinkTo(KafkaUtil.jsonSink(cfg.kafkaBootstrap(), "dws.order_summary"))
                .name("kafka-dws-order-summary")
                .uid("kafka-dws-order-summary");

        env.execute("DwdToDwsJob");
    }
}
