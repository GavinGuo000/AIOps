package com.idap.streaming.util;

import com.fasterxml.jackson.databind.JsonNode;
import com.idap.streaming.model.DirtyRecord;
import com.idap.streaming.model.OrderEvent;

import java.math.BigDecimal;

/**
 * 订单字段清洗与类型转换（ODS -> DWD）。
 * 校验失败抛出 DirtyDataException（携带脏数据记录），由算子路由到
 * dwd.order_detail_dirty（Kafka + Iceberg），不得无条件丢弃。
 */
public final class OrderCleaner {

    private OrderCleaner() {
    }

    /**
     * 清洗一条 CDC 变更。
     *
     * @param change    解析后的信封
     * @param topic     来源 topic
     * @param partition 来源分区
     * @param offset    来源 offset
     */
    public static OrderEvent clean(DebeziumParser.RawChange change, String topic, int partition, long offset)
            throws DirtyDataException {
        JsonNode node = DebeziumParser.payload(change);
        if (node == null || !node.isObject()) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "缺少数据镜像（op=" + change.op + " 时 before/after 为空）", null, null);
        }

        // 主键：必须可解析为正整数
        Long orderId = readLong(node, "order_id");
        if (orderId == null || orderId <= 0) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "order_id 缺失或非法（要求正整数）", orderId, text(node, "create_time"));
        }

        // 用户ID：非空字符串
        String userId = text(node, "user_id");
        if (userId == null || userId.isBlank()) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "user_id 为空", orderId, text(node, "create_time"));
        }

        // 商品ID
        Long productId = readLong(node, "product_id");
        if (productId == null || productId <= 0) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "product_id 缺失或非法（要求正整数）", orderId, text(node, "create_time"));
        }

        // 金额：数值或数值字符串 -> BigDecimal；负数拒绝（0 元单交由质量规则判定）
        BigDecimal amount = readDecimal(node, "amount");
        if (amount == null) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "amount 缺失或非法（要求数值）", orderId, text(node, "create_time"));
        }
        if (amount.signum() < 0) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "amount 为负数: " + amount.toPlainString(), orderId, text(node, "create_time"));
        }
        amount = amount.setScale(2, java.math.RoundingMode.HALF_UP);

        // 状态：整数
        Long status = readLong(node, "status");
        if (status == null) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "status 缺失或非法（要求整数）", orderId, text(node, "create_time"));
        }

        // 时间：create_time 必填且可解析；update_time 缺失时回退 create_time
        String createTimeRaw = text(node, "create_time");
        java.time.LocalDateTime createTime = TimeUtil.parseFlexible(createTimeRaw);
        if (createTime == null) {
            throw dirty(change, topic, partition, offset, "VALIDATION_ERROR",
                    "create_time 缺失或非法: " + createTimeRaw, orderId, createTimeRaw);
        }
        String updateTimeRaw = text(node, "update_time");
        java.time.LocalDateTime updateTime = TimeUtil.parseFlexible(updateTimeRaw);
        if (updateTime == null) {
            updateTime = createTime;
        }

        OrderEvent event = new OrderEvent();
        event.orderId = orderId;
        event.userId = userId.trim();
        event.productId = productId;
        event.amount = amount;
        event.status = status.intValue();
        event.createTime = TimeUtil.format(createTime);
        event.updateTime = TimeUtil.format(updateTime);
        event.etlTime = TimeUtil.now();
        event.op = change.op;
        return event;
    }

    /** 读取长整型字段（兼容数值与数值字符串） */
    private static Long readLong(JsonNode node, String field) {
        JsonNode v = node.get(field);
        if (v == null || v.isNull()) {
            return null;
        }
        if (v.isNumber()) {
            return v.asLong();
        }
        if (v.isTextual()) {
            try {
                return Long.parseLong(v.asText().trim());
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    /** 读取金额字段（兼容数值与数值字符串） */
    private static BigDecimal readDecimal(JsonNode node, String field) {
        JsonNode v = node.get(field);
        if (v == null || v.isNull()) {
            return null;
        }
        if (v.isNumber()) {
            return v.decimalValue();
        }
        if (v.isTextual()) {
            try {
                return new BigDecimal(v.asText().trim());
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    /** 读取文本字段 */
    private static String text(JsonNode node, String field) {
        JsonNode v = node.get(field);
        if (v == null || v.isNull()) {
            return null;
        }
        return v.asText();
    }

    /** 构造脏数据异常（保留原始报文与来源位点） */
    private static DirtyDataException dirty(DebeziumParser.RawChange change, String topic, int partition,
                                            long offset, String errorType, String message,
                                            Long orderId, String eventTimeRaw) {
        DirtyRecord record = new DirtyRecord(change.raw, errorType, message);
        record.orderId = orderId;
        record.sourceTopic = topic;
        record.sourcePartition = partition;
        record.sourceOffset = offset;
        java.time.LocalDateTime eventTime = TimeUtil.parseFlexible(eventTimeRaw);
        record.eventTime = eventTime == null ? null : TimeUtil.format(eventTime);
        record.etlTime = TimeUtil.now();
        return new DirtyDataException(record);
    }
}
