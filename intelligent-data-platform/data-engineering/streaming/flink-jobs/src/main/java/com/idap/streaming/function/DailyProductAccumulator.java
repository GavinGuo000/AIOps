package com.idap.streaming.function;

import com.idap.streaming.model.DailySales;
import com.idap.streaming.model.SalesSummary;
import com.idap.streaming.util.SalesMath;
import com.idap.streaming.util.TimeUtil;
import org.apache.flink.api.common.state.StateTtlConfig;
import org.apache.flink.api.common.state.ValueState;
import org.apache.flink.api.common.state.ValueStateDescriptor;
import org.apache.flink.api.common.time.Time;
import org.apache.flink.api.common.typeinfo.TypeInformation;
import org.apache.flink.configuration.Configuration;
import org.apache.flink.streaming.api.functions.KeyedProcessFunction;
import org.apache.flink.util.Collector;

import java.math.BigDecimal;

/**
 * 商品日销售累计：将分钟窗口结果按 product_id + stat_date 累加，
 * 每次更新输出当日累计值，upsert 写 Doris ads_product_sales
 * （Unique Key(product_id, stat_date)，重复写入为幂等覆盖）。
 * 状态 TTL 2 天：跨天迟到数据在 TTL 内仍可正确累计，过期自动清理。
 */
public class DailyProductAccumulator extends KeyedProcessFunction<String, SalesSummary, DailySales> {

    private transient ValueState<DailySales> state;

    @Override
    public void open(Configuration parameters) {
        ValueStateDescriptor<DailySales> desc =
                new ValueStateDescriptor<>("daily-product-sales", TypeInformation.of(DailySales.class));
        desc.enableTimeToLive(StateTtlConfig.newBuilder(Time.days(2))
                .setUpdateType(StateTtlConfig.UpdateType.OnCreateAndWrite)
                .setStateVisibility(StateTtlConfig.StateVisibility.NeverReturnExpired)
                .build());
        state = getRuntimeContext().getState(desc);
    }

    @Override
    public void processElement(SalesSummary s, Context ctx, Collector<DailySales> out) throws Exception {
        DailySales cur = state.value();
        if (cur == null) {
            cur = new DailySales();
            cur.statDate = TimeUtil.statDateOf(s.windowStart);
            cur.productId = s.productId;
            cur.orderCount = 0;
            cur.totalAmount = BigDecimal.ZERO;
        }
        cur.orderCount += s.orderCount;
        cur.totalAmount = SalesMath.scale2(cur.totalAmount.add(s.totalAmount));
        cur.avgAmount = SalesMath.avg(cur.totalAmount, cur.orderCount);
        cur.updateTime = TimeUtil.now();
        state.update(cur);
        // 输出副本，避免状态对象与下游共享
        out.collect(cur.copy());
    }
}
