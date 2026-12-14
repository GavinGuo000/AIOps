package com.idap.batch.job;

import com.idap.batch.agg.DailySummaryAggregator;
import com.idap.batch.util.ArgsUtil;
import com.idap.batch.util.DorisLoadConfig;
import com.idap.batch.util.DorisStreamLoader;
import com.idap.batch.util.SparkSessionFactory;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.SparkSession;

import static org.apache.spark.sql.functions.col;

/**
 * 历史补数作业：重算指定日期范围（--start-date/--end-date 必填，闭区间）的
 *   1) iceberg.dws.order_daily（overwritePartitions 仅覆盖范围内分区）
 *   2) Doris ads.ads_order_daily（Unique Key 覆盖）
 *   3) Doris ads.ads_order_detail（范围内 dwd 明细，op='d' 除外，Unique Key(order_id) 覆盖）
 * 幂等性：重复执行结果一致（分区覆盖 + Unique Key upsert）；
 * 注意：范围内无订单的日期不会生成汇总行，也不会清除 Doris 中该日期的旧数据。
 */
public class HistoryBackfillJob {

    public static void main(String[] args) {
        ArgsUtil params = ArgsUtil.fromArgs(args);
        String startDate = params.getRequired("start-date");
        String endDate = params.getRequired("end-date");

        SparkSession spark = SparkSessionFactory.create("IDAP-HistoryBackfill", params);
        try {
            Dataset<Row> orders = spark.table("iceberg.dwd.order_detail");
            Dataset<Row> rangeOrders = DailySummaryAggregator.filterDateRange(orders, startDate, endDate);

            // 1) 日汇总重算 + 覆盖写 Iceberg
            Dataset<Row> daily = DailySummaryAggregator.aggregate(rangeOrders);
            daily.writeTo("iceberg.dws.order_daily").overwritePartitions();

            // 2) 日汇总 Stream Load 到 Doris
            DorisLoadConfig dailyConfig = DorisLoadConfig.fromArgs(
                    params, "ads", "ads_order_daily", "backfill_daily");
            DorisStreamLoader.load(daily, dailyConfig);

            // 3) 明细回填 Doris（列与 ads.ads_order_detail DDL 对齐，不含 op）
            Dataset<Row> detail = rangeOrders
                    .filter(col("op").isNull().or(col("op").notEqual("d")))
                    .select("order_id", "user_id", "product_id", "amount", "status",
                            "create_time", "update_time", "etl_time");
            DorisLoadConfig detailConfig = DorisLoadConfig.fromArgs(
                    params, "ads", "ads_order_detail", "backfill_detail");
            DorisStreamLoader.load(detail, detailConfig);
        } finally {
            spark.stop();
        }
    }
}