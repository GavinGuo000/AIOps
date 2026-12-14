package com.idap.streaming.model;

import java.math.BigDecimal;

/**
 * 商品日销售累计（DwdToDwsJob 将分钟窗口结果按 product_id+stat_date 累计，
 * upsert 写 Doris ads_product_sales，Unique Key(product_id, stat_date) 幂等覆盖）。
 */
public class DailySales {

    /** 统计日期（yyyy-MM-dd） */
    public String statDate;
    /** 商品ID */
    public long productId;
    /** 当日累计订单数 */
    public long orderCount;
    /** 当日累计销售额 */
    public BigDecimal totalAmount;
    /** 平均订单金额 */
    public BigDecimal avgAmount;
    /** 最近更新时间（ISO-8601 字符串） */
    public String updateTime;

    public DailySales() {
    }

    /** 输出副本（避免状态对象被下游共享后再次修改） */
    public DailySales copy() {
        DailySales c = new DailySales();
        c.statDate = this.statDate;
        c.productId = this.productId;
        c.orderCount = this.orderCount;
        c.totalAmount = this.totalAmount;
        c.avgAmount = this.avgAmount;
        c.updateTime = this.updateTime;
        return c;
    }
}
