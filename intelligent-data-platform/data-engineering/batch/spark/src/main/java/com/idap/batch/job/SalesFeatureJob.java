package com.idap.batch.job;

import com.idap.batch.agg.DailySummaryAggregator;
import com.idap.batch.feature.SalesFeatureBuilder;
import com.idap.batch.util.ArgsUtil;
import com.idap.batch.util.SparkSessionFactory;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.SparkSession;

/**
 * 销售额预测特征作业：dwd.order_detail → 日汇总 → 特征 →
 *   1) iceberg.ads.sales_features（overwritePartitions 幂等全量重算）
 *   2) Parquet（--feature.parquet.path，默认 s3a://warehouse/features/sales_features，
 *      供 ml-platform 训练读取）
 * 说明：特征含 lag/rolling 历史窗口，必须全量重算（不做日期过滤），
 *       否则窗口截断导致特征失真。
 */
public class SalesFeatureJob {

    public static void main(String[] args) {
        ArgsUtil params = ArgsUtil.fromArgs(args);
        SparkSession spark = SparkSessionFactory.create("IDAP-SalesFeature", params);
        try {
            Dataset<Row> orders = spark.table("iceberg.dwd.order_detail");
            Dataset<Row> daily = DailySummaryAggregator.aggregate(orders);
            Dataset<Row> features = SalesFeatureBuilder.build(daily);

            features.writeTo("iceberg.ads.sales_features").overwritePartitions();

            String parquetPath = params.get("feature.parquet.path",
                    "FEATURE_PARQUET_PATH", "s3a://warehouse/features/sales_features");
            features.write()
                    .mode("overwrite")
                    .partitionBy("stat_date")
                    .parquet(parquetPath);
        } finally {
            spark.stop();
        }
    }
}