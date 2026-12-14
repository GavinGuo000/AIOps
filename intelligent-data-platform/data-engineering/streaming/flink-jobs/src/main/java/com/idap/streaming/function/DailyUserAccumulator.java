package com.idap.streaming.function;

import com.idap.streaming.model.SalesSummary;
import com.idap.streaming.model.UserDailySummary;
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
 * 用户日订单累计：按 user_id + stat_date 累加分钟窗口结果，
 * 发布到 Kafka dws.order_summary（当日累计快照，下游按主键幂等消费）。
 */
public class DailyUserAccumulator extends KeyedProcessFunction<String, SalesSummary, UserDailySummary> {

    private transient ValueState<UserDailySummary> state;

    @Override
    public void open(Configuration parameters) {
        ValueStateDescriptor<UserDailySummary> desc =
                new ValueStateDescriptor<>("daily-user-summary", TypeInformation.of(UserDailySummary.class));
        desc.enableTimeToLive(StateTtlConfig.newBuilder(Time.days(2))
                .setUpdateType(StateTtlConfig.UpdateType.OnCreateAndWrite)
                .setStateVisibility(StateTtlConfig.StateVisibility.NeverReturnExpired)
                .build());
        state = getRuntimeContext().getState(desc);
    }

    @Override
    public void processElement(SalesSummary s, Context ctx, Collector<UserDailySummary> out) throws Exception {
        UserDailySummary cur = state.value();
        if (cur == null) {
            cur = new UserDailySummary();
            cur.statDate = TimeUtil.statDateOf(s.windowStart);
            cur.userId = s.userId;
            cur.orderCount = 0;
            cur.totalAmount = BigDecimal.ZERO;
        }
        cur.orderCount += s.orderCount;
        cur.totalAmount = SalesMath.scale2(cur.totalAmount.add(s.totalAmount));
        cur.avgAmount = SalesMath.avg(cur.totalAmount, cur.orderCount);
        cur.updateTime = TimeUtil.now();
        state.update(cur);
        out.collect(cur.copy());
    }
}
