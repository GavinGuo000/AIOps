package com.idap.streaming;

import com.idap.streaming.function.SalesAggregateFunction;
import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.model.SalesSummary;
import com.idap.streaming.util.SalesMath;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 分钟窗口聚合逻辑测试（order_count/total_amount/avg_amount、累加器合并）。
 */
class SalesAggregationTest {

    private static OrderEvent order(long id, long productId, String userId, String amount) {
        OrderEvent e = new OrderEvent();
        e.orderId = id;
        e.productId = productId;
        e.userId = userId;
        e.amount = new BigDecimal(amount);
        e.status = 1;
        e.createTime = "2026-12-14T10:00:00";
        e.updateTime = "2026-12-14T10:00:00";
        e.op = "c";
        return e;
    }

    @Test
    void 增量聚合计数与金额() {
        SalesAggregateFunction fn = new SalesAggregateFunction();
        SalesAggregateFunction.Acc acc = fn.createAccumulator();
        fn.add(order(1001, 2001, "U001", "200.00"), acc);
        fn.add(order(1003, 2001, "U001", "150.00"), acc);
        SalesSummary s = fn.getResult(acc);
        assertEquals(2, s.orderCount);
        assertEquals(new BigDecimal("350.00"), s.totalAmount);
        assertEquals(new BigDecimal("175.00"), s.avgAmount);
        assertEquals(2001L, s.productId);
        assertEquals("U001", s.userId);
    }

    @Test
    void 累加器合并() {
        SalesAggregateFunction fn = new SalesAggregateFunction();
        SalesAggregateFunction.Acc a = fn.createAccumulator();
        fn.add(order(1001, 2001, "U001", "200.00"), a);
        SalesAggregateFunction.Acc b = fn.createAccumulator();
        fn.add(order(1002, 2001, "U001", "350.00"), b);
        SalesSummary s = fn.getResult(fn.merge(a, b));
        assertEquals(2, s.orderCount);
        assertEquals(new BigDecimal("550.00"), s.totalAmount);
        assertEquals(new BigDecimal("275.00"), s.avgAmount);
    }

    @Test
    void 平均金额四舍五入两位小数() {
        // 100 / 3 = 33.333... -> 33.33
        assertEquals(new BigDecimal("33.33"), SalesMath.avg(new BigDecimal("100.00"), 3));
        // 200 / 3 = 66.666... -> 66.67
        assertEquals(new BigDecimal("66.67"), SalesMath.avg(new BigDecimal("200.00"), 3));
    }

    @Test
    void 零订单平均金额返回零() {
        assertEquals(new BigDecimal("0.00"), SalesMath.avg(BigDecimal.ZERO, 0));
    }
}
