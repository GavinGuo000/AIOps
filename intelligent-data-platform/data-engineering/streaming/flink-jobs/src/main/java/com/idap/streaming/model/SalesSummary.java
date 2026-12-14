package com.idap.streaming.model;

import java.math.BigDecimal;

/**
 * DWS 分钟窗口销售汇总（契约 §11）：
 * {window_start,window_end,product_id,user_id,order_count,total_amount,avg_amount}
 * window_start/window_end 为 epoch 毫秒（UTC），JSON Schema 见 contracts/dws-summary.schema.json。
 */
public class SalesSummary {

    /** 窗口起始（epoch 毫秒，含） */
    public long windowStart;
    /** 窗口结束（epoch 毫秒，不含） */
    public long windowEnd;
    /** 商品ID */
    public long productId;
    /** 用户ID */
    public String userId;
    /** 订单数 */
    public long orderCount;
    /** 销售总额 */
    public BigDecimal totalAmount;
    /** 平均订单金额 */
    public BigDecimal avgAmount;

    public SalesSummary() {
    }
}
