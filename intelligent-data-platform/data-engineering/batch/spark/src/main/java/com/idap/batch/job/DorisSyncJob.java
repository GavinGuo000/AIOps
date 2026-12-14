package com.idap.batch.job;

import com.idap.batch.util.ArgsUtil;
import com.idap.batch.util.DorisLoadConfig;
import com.idap.batch.util.DorisStreamLoader;
import com.idap.batch.util.SparkSessionFactory;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.SparkSession;

import java.util.Arrays;

/**
 * 通用 Iceberg → Doris 同步作业（Stream Load）。
 * 参数：
 *   --iceberg.table   源表（默认 dwd.order_detail，自动加 iceberg. catalog 前缀）
 *   --doris.database  目标库（默认 ads）
 *   --doris.table     目标表（默认 ads_order_detail）
 *   --columns         可选，逗号分隔列清单（缺省同步全部列，列名须与 Doris 表对齐）
 *   --where           可选，Spark SQL 过滤表达式（如 "status >= 1"）
 * 幂等：目标表 Unique Key 模型，重复同步为覆盖更新。
 */
public class DorisSyncJob {

    public static void main(String[] args) {
        ArgsUtil params = ArgsUtil.fromArgs(args);
        String icebergTable = params.get("iceberg.table", "dwd.order_detail");
        String database = params.get("doris.database", "ads");
        String dorisTable = params.get("doris.table", "ads_order_detail");

        SparkSession spark = SparkSessionFactory.create("IDAP-DorisSync", params);
        try {
            Dataset<Row> df = spark.table("iceberg." + icebergTable);

            String where = params.get("where", null);
            if (where != null && !where.isBlank()) {
                df = df.filter(where);
            }
            String columns = params.get("columns", null);
            if (columns != null && !columns.isBlank()) {
                String[] cols = Arrays.stream(columns.split(","))
                        .map(String::trim)
                        .filter(s -> !s.isEmpty())
                        .toArray(String[]::new);
                df = df.selectExpr(cols);
            }

            DorisLoadConfig config = DorisLoadConfig.fromArgs(params, database, dorisTable, "sync");
            DorisStreamLoader.load(df, config);
        } finally {
            spark.stop();
        }
    }
}