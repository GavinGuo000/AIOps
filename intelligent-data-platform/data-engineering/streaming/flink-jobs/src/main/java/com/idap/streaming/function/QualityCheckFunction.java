package com.idap.streaming.function;

import com.idap.streaming.model.DirtyRecord;
import com.idap.streaming.model.KafkaMessage;
import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.quality.QualityRule;
import com.idap.streaming.util.JsonUtil;
import com.idap.streaming.util.TimeUtil;
import org.apache.flink.configuration.Configuration;
import org.apache.flink.metrics.Counter;
import org.apache.flink.metrics.groups.OperatorMetricGroup;
import org.apache.flink.streaming.api.functions.ProcessFunction;
import org.apache.flink.util.Collector;
import org.apache.flink.util.OutputTag;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 实时质量检查算子（空值/主键/金额/时间）。
 * 处理策略（不得无条件丢弃）：
 * - ERROR 级违规：
 *   - route-dirty（默认）：记录路由到脏数据通道（Kafka + Iceberg），主输出不再下发该记录，
 *     下游被"记录级阻断"，原始数据完整留存可回放；
 *   - fail-job：抛出异常使作业失败，checkpoint 停止推进，整条链路阻断，
 *     需人工修复数据/规则后从 checkpoint/savepoint 恢复。
 * - WARN 级违规：记录同样写入脏数据通道留痕（告警），但主输出继续下发。
 * 指标：每条规则 pass/fail 计数器（Flink metrics，可被 Prometheus 抓取）。
 */
public class QualityCheckFunction extends ProcessFunction<KafkaMessage, OrderEvent> {

    private static final Logger LOG = LoggerFactory.getLogger(QualityCheckFunction.class);

    /** 脏数据侧输出标签 */
    public static final OutputTag<DirtyRecord> DIRTY_TAG = new OutputTag<DirtyRecord>("quality-dirty") {
    };

    /** ERROR 策略：路由脏数据通道 */
    public static final String POLICY_ROUTE_DIRTY = "route-dirty";
    /** ERROR 策略：作业失败阻断 */
    public static final String POLICY_FAIL_JOB = "fail-job";

    private final String errorPolicy;
    private final List<QualityRule> rules;

    private transient Map<String, Counter> passCounters;
    private transient Map<String, Counter> failCounters;
    private transient Counter checkedCounter;

    public QualityCheckFunction(String errorPolicy, List<QualityRule> rules) {
        this.errorPolicy = errorPolicy;
        this.rules = rules;
    }

    @Override
    public void open(Configuration parameters) {
        OperatorMetricGroup group = getRuntimeContext().getMetricGroup().addGroup("quality");
        passCounters = new HashMap<>();
        failCounters = new HashMap<>();
        for (QualityRule rule : rules) {
            passCounters.put(rule.name, group.counter(rule.name + "_pass"));
            failCounters.put(rule.name, group.counter(rule.name + "_fail"));
        }
        checkedCounter = group.counter("records_checked");
    }

    @Override
    public void processElement(KafkaMessage msg, Context ctx, Collector<OrderEvent> out) throws Exception {
        OrderEvent event;
        try {
            event = JsonUtil.fromJson(msg.value, OrderEvent.class);
        } catch (Exception e) {
            DirtyRecord record = new DirtyRecord(msg.value, "PARSE_ERROR",
                    "DWD 事件解析失败: " + e.getMessage());
            record.sourceTopic = msg.topic;
            record.sourcePartition = msg.partition;
            record.sourceOffset = msg.offset;
            record.etlTime = TimeUtil.now();
            ctx.output(DIRTY_TAG, record);
            return;
        }
        checkedCounter.inc();

        List<String> errorViolations = new ArrayList<>();
        List<String> warnViolations = new ArrayList<>();
        for (QualityRule rule : rules) {
            String violation = rule.evaluate(event);
            if (violation == null) {
                passCounters.get(rule.name).inc();
            } else {
                failCounters.get(rule.name).inc();
                String detail = "[" + rule.severity + "] " + rule.name + ": " + violation;
                if (rule.severity == QualityRule.Severity.ERROR) {
                    errorViolations.add(detail);
                } else {
                    warnViolations.add(detail);
                }
            }
        }

        // WARN：留痕告警，不阻断
        if (!warnViolations.isEmpty()) {
            LOG.warn("订单 {} 命中 WARN 规则: {}", event.orderId, String.join("; ", warnViolations));
            ctx.output(DIRTY_TAG, buildDirty(msg, event, "QUALITY_ERROR", String.join("; ", warnViolations)));
        }

        if (!errorViolations.isEmpty()) {
            String message = String.join("; ", errorViolations);
            if (POLICY_FAIL_JOB.equals(errorPolicy)) {
                // 阻断策略：作业失败，链路停止推进（数据保留在 Kafka，可回放）
                throw new RuntimeException("质量 ERROR 阻断（fail-job 策略），订单 " + event.orderId + ": " + message);
            }
            // 默认策略：记录级阻断 + 脏数据通道完整留存
            LOG.error("订单 {} 命中 ERROR 规则，路由脏数据通道: {}", event.orderId, message);
            ctx.output(DIRTY_TAG, buildDirty(msg, event, "QUALITY_ERROR", message));
            return;
        }

        out.collect(event);
    }

    private DirtyRecord buildDirty(KafkaMessage msg, OrderEvent event, String errorType, String message) {
        DirtyRecord record = new DirtyRecord(msg.value, errorType, message);
        record.orderId = event.orderId;
        record.sourceTopic = msg.topic;
        record.sourcePartition = msg.partition;
        record.sourceOffset = msg.offset;
        record.eventTime = event.createTime;
        record.etlTime = TimeUtil.now();
        return record;
    }
}
