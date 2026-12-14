package com.idap.batch.job;

import com.idap.batch.agg.DailySummaryAggregator;
import com.idap.batch.util.ArgsUtil;
import com.idap.batch.util.DorisLoadConfig;
import com.idap.batch.util.DorisStreamLoader;
import com.idap.batch.util.SparkSessionFactory;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.SparkSession;

/**
 * 订单日汇总作业：iceberg.dwd.order_detail → iceberg.dws.order_daily → Doris ads.ads_order_daily。
 * 幂等：Iceberg overwritePartitions 动态分区覆盖 + Doris Unique Key(stat_date,product_id) 覆盖。
 * 参数：--start-date/--end-date 可选（按 create_time 日期闭区间过滤）；--skip-doris 跳过 Doris 写入。
 */
public class OrderDailySummaryJob {

    public static void main(String[] args) {
        ArgsUtil params = ArgsUtil.fromArgs(args);
        SparkSession spark = SparkSessionFactory.create("IDAP-OrderDailySummary", params);
        try {
            Dataset<Row> orders = spark.table("iceberg.dwd.order_detail");
            orders = DailySummaryAggregator.filterDateRange(orders,
                    params.get("start-date", null), params.get("end-date", null));

            Dataset<Row> daily = DailySummaryAggregator.aggregate(orders);
            // 动态分区覆盖：仅重写本次结果涉及的 stat_date 分区
            daily.writeTo("iceberg.dws.order_daily").overwritePartitions();

            if (!params.getBoolean("skip-doris", false)) {
                DorisLoadConfig config = DorisLoadConfig.fromArgs(
                        params, "ads", "ads_order_daily", "order_daily");
                DorisStreamLoader.load(daily, config);
            }
        } finally {
            spark.stop();
        }
    }
}