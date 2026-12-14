package com.idap.streaming.model;

import java.math.BigDecimal;

/**
 * 用户日订单汇总（发布到 Kafka dws.order_summary）。
 */
public class UserDailySummary {

    /** 统计日期（yyyy-MM-dd） */
    public String statDate;
    /** 用户ID */
    public String userId;
    /** 当日累计订单数 */
    public long orderCount;
    /** 当日累计消费金额 */
    public BigDecimal totalAmount;
    /** 平均订单金额 */
    public BigDecimal avgAmount;
    /** 最近更新时间（ISO-8601 字符串） */
    public String updateTime;

    public UserDailySummary() {
    }

    /** 输出副本（避免状态对象被下游共享后再次修改） */
    public UserDailySummary copy() {
        UserDailySummary c = new UserDailySummary();
        c.statDate = this.statDate;
        c.userId = this.userId;
        c.orderCount = this.orderCount;
        c.totalAmount = this.totalAmount;
        c.avgAmount = this.avgAmount;
        c.updateTime = this.updateTime;
        return c;
    }
}
