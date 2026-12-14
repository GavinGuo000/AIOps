package com.idap.streaming.function;

import com.idap.streaming.model.SalesSummary;
import org.apache.flink.streaming.api.functions.windowing.ProcessWindowFunction;
import org.apache.flink.streaming.api.windowing.windows.TimeWindow;
import org.apache.flink.util.Collector;

/**
 * 为增量聚合结果补充窗口起止时间（epoch 毫秒）。
 */
public class SalesWindowFunction extends ProcessWindowFunction<SalesSummary, SalesSummary, String, TimeWindow> {

    @Override
    public void process(String key, Context context, Iterable<SalesSummary> elements, Collector<SalesSummary> out) {
        for (SalesSummary s : elements) {
            s.windowStart = context.window().getStart();
            s.windowEnd = context.window().getEnd();
            out.collect(s);
        }
    }
}
