package com.idap.streaming.model;

import com.idap.streaming.util.TimeUtil;

import java.math.BigDecimal;

/**
 * DWD 订单明细事件（契约 §11）。
 * JSON 形如：{order_id,user_id,product_id,amount,status,create_time,update_time,etl_time,op}
 * 时间字段统一使用 ISO-8601 本地时间字符串（如 2026-12-14T10:00:00），
 * 避免 java.time 类型进入 Flink Kryo 序列化路径。
 * 公共字段 + 无参构造，满足 Flink POJO 序列化规则。
 */
public class OrderEvent {

    /** 订单ID（主键） */
    public long orderId;
    /** 用户ID */
    public String userId;
    /** 商品ID */
    public long productId;
    /** 订单金额 */
    public BigDecimal amount;
    /** 订单状态：0待支付 1已支付 2已发货 3已完成 4已取消 5已退款 */
    public int status;
    /** 下单时间（ISO-8601 字符串） */
    public String createTime;
    /** 更新时间（ISO-8601 字符串） */
    public String updateTime;
    /** ETL 处理时间（ISO-8601 字符串） */
    public String etlTime;
    /** CDC 操作类型：c/u/d/r */
    public String op;

    public OrderEvent() {
    }

    /** 事件时间毫秒（用于 Watermark/窗口；按 UTC 解释本地时间，仅做排序比较） */
    public long createTimeMillis() {
        return TimeUtil.toEpochMillis(createTime);
    }
}
