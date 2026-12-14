package com.idap.batch.feature;

import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.expressions.Window;
import org.apache.spark.sql.expressions.WindowSpec;

import static org.apache.spark.sql.functions.coalesce;
import static org.apache.spark.sql.functions.col;
import static org.apache.spark.sql.functions.current_timestamp;
import static org.apache.spark.sql.functions.dayofmonth;
import static org.apache.spark.sql.functions.expr;
import static org.apache.spark.sql.functions.lag;
import static org.apache.spark.sql.functions.lit;
import static org.apache.spark.sql.functions.round;
import static org.apache.spark.sql.functions.sum;
import static org.apache.spark.sql.functions.when;

/**
 * 销售额预测特征构建器：dws.order_daily → ads.sales_features。
 * 防标签泄漏：rolling 窗口为 [-7,-1] / [-30,-1]（按自然日，不含当日）；
 * target_amount 为当日销售额（标签）。lag 为行级偏移（假设日汇总连续，
 * 缺失日期时取最近可用行）。输出列序与 sql/iceberg/06_ads.sql DDL 一致。
 */
public final class SalesFeatureBuilder {

    private SalesFeatureBuilder() {
    }

    public static Dataset<Row> build(Dataset<Row> daily) {
        // DATE cast long = epoch 天数，rangeBetween 按自然日偏移
        Dataset<Row> base = daily.withColumn("date_long", col("stat_date").cast("long"));
        WindowSpec byProduct = Window.partitionBy("product_id").orderBy("date_long");
        WindowSpec last7d = byProduct.rangeBetween(-7, -1);
        WindowSpec last30d = byProduct.rangeBetween(-30, -1);

        Dataset<Row> features = base
                .withColumn("lag_1d_amount", lag(col("total_amount"), 1).over(byProduct))
                .withColumn("lag_7d_amount", lag(col("total_amount"), 7).over(byProduct))
                // 空窗（历史不足）补 0；lag 保留 null 由训练侧处理
                .withColumn("rolling_7d_amount",
                        coalesce(sum(col("total_amount")).over(last7d), lit(0))
                                .cast("decimal(18,2)"))
                .withColumn("rolling_7d_order_count",
                        coalesce(sum(col("order_count")).over(last7d), lit(0L)))
                .withColumn("rolling_30d_amount",
                        coalesce(sum(col("total_amount")).over(last30d), lit(0))
                                .cast("decimal(18,2)"))
                .withColumn("rolling_30d_order_count",
                        coalesce(sum(col("order_count")).over(last30d), lit(0L)))
                .withColumn("rolling_7d_avg_amount",
                        round(col("rolling_7d_amount").divide(7), 2).cast("decimal(18,2)"))
                // Spark dayofweek：1=周日..7=周六；换算 ISO：1=周一..7=周日
                .withColumn("day_of_week", expr("(dayofweek(stat_date) + 5) % 7 + 1"))
                .withColumn("day_of_month", dayofmonth(col("stat_date")))
                .withColumn("is_weekend",
                        when(expr("(dayofweek(stat_date) + 5) % 7 + 1").geq(6), 1).otherwise(0))
                .withColumn("target_amount", col("total_amount"))
                .withColumn("update_time", current_timestamp());

        return features.select("stat_date", "product_id",
                "lag_1d_amount", "lag_7d_amount",
                "rolling_7d_amount", "rolling_7d_order_count", "rolling_7d_avg_amount",
                "rolling_30d_amount", "rolling_30d_order_count",
                "day_of_week", "day_of_month", "is_weekend",
                "target_amount", "update_time");
    }
}