package com.idap.streaming.function;

import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.model.SalesSummary;
import com.idap.streaming.util.SalesMath;
import org.apache.flink.api.common.functions.AggregateFunction;

import java.math.BigDecimal;

/**
 * 分钟窗口增量聚合：order_count / total_amount / avg_amount。
 * 累加器为公共字段 POJO（Flink 可序列化）；纯逻辑可单测。
 */
public class SalesAggregateFunction implements AggregateFunction<OrderEvent, SalesAggregateFunction.Acc, SalesSummary> {

    /** 聚合累加器 */
    public static class Acc {
        /** 订单数 */
        public long count;
        /** 金额合计 */
        public BigDecimal total = BigDecimal.ZERO;
        /** 商品ID（首条记录写入） */
        public long productId;
        /** 用户ID（首条记录写入） */
        public String userId;
    }

    @Override
    public Acc createAccumulator() {
        return new Acc();
    }

    @Override
    public Acc add(OrderEvent e, Acc acc) {
        if (acc.count == 0) {
            acc.productId = e.productId;
            acc.userId = e.userId;
        }
        acc.count += 1;
        acc.total = acc.total.add(e.amount == null ? BigDecimal.ZERO : e.amount);
        return acc;
    }

    @Override
    public SalesSummary getResult(Acc acc) {
        SalesSummary s = new SalesSummary();
        s.productId = acc.productId;
        s.userId = acc.userId;
        s.orderCount = acc.count;
        s.totalAmount = SalesMath.scale2(acc.total);
        s.avgAmount = SalesMath.avg(acc.total, acc.count);
        // window_start/window_end 由 SalesWindowFunction 填充
        return s;
    }

    @Override
    public Acc merge(Acc a, Acc b) {
        Acc merged = new Acc();
        merged.count = a.count + b.count;
        merged.total = a.total.add(b.total);
        merged.productId = a.count > 0 ? a.productId : b.productId;
        merged.userId = a.count > 0 ? a.userId : b.userId;
        return merged;
    }
}
