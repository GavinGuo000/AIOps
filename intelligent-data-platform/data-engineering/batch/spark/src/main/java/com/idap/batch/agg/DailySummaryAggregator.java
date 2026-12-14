package com.idap.batch.agg;

import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;

import static org.apache.spark.sql.functions.col;
import static org.apache.spark.sql.functions.count;
import static org.apache.spark.sql.functions.countDistinct;
import static org.apache.spark.sql.functions.current_timestamp;
import static org.apache.spark.sql.functions.lit;
import static org.apache.spark.sql.functions.round;
import static org.apache.spark.sql.functions.sum;
import static org.apache.spark.sql.functions.to_date;

/**
 * 订单日汇总聚合器：dwd.order_detail → dws.order_daily。
 * 口径：按 to_date(create_time) + product_id 分组；过滤 op='d'（删除事件不计入销售）；
 * user_count 为下单用户去重数。输出列序与 sql/iceberg/05_dws.sql DDL 一致。
 */
public final class DailySummaryAggregator {

    private DailySummaryAggregator() {
    }

    public static Dataset<Row> aggregate(Dataset<Row> orders) {
        Dataset<Row> valid = orders
                // op 为空视为有效（兼容历史数据）；op='d' 为删除事件，排除
                .filter(col("op").isNull().or(col("op").notEqual("d")))
                .withColumn("stat_date", to_date(col("create_time")))
                .filter(col("stat_date").isNotNull());

        Dataset<Row> grouped = valid.groupBy("stat_date", "product_id")
                .agg(count(lit(1)).alias("order_count"),
                        sum(col("amount")).alias("total_amount"),
                        countDistinct(col("user_id")).alias("user_count"));

        // sum(decimal(18,2)) 在 Spark 中提升为 decimal(28,2)，显式 cast 回 DDL 精度，
        // 避免 Iceberg 写入时 schema 不兼容
        return grouped
                .withColumn("total_amount", round(col("total_amount"), 2).cast("decimal(18,2)"))
                .withColumn("avg_amount",
                        round(col("total_amount").divide(col("order_count")), 2).cast("decimal(18,2)"))
                .withColumn("update_time", current_timestamp())
                .select("stat_date", "product_id", "order_count", "total_amount",
                        "avg_amount", "user_count", "update_time");
    }

    /**
     * 按 create_time 日期范围过滤（闭区间）。start/end 为空则跳过对应边界，
     * 用于历史补数/增量重算。
     */
    public static Dataset<Row> filterDateRange(Dataset<Row> df, String startDate, String endDate) {
        Dataset<Row> result = df;
        if (startDate != null && !startDate.isBlank()) {
            result = result.filter(to_date(col("create_time")).geq(to_date(lit(startDate))));
        }
        if (endDate != null && !endDate.isBlank()) {
            result = result.filter(to_date(col("create_time")).leq(to_date(lit(endDate))));
        }
        return result;
    }
}