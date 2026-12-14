package com.idap.batch;

import com.idap.batch.agg.DailySummaryAggregator;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.RowFactory;
import org.apache.spark.sql.SparkSession;
import org.apache.spark.sql.types.DataTypes;
import org.apache.spark.sql.types.StructType;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 日汇总聚合测试：本地 SparkSession（local[2]），不依赖外部服务。
 * 样例订单 1001/1002/1003 与 sql/mysql/01_shop.sql 一致，另加 op=d 行验证排除。
 */
class DailySummaryAggregatorTest {

    private static SparkSession spark;

    @BeforeAll
    static void setUp() {
        spark = SparkSession.builder()
                .appName("DailySummaryAggregatorTest")
                .master("local[2]")
                .config("spark.sql.shuffle.partitions", "2")
                .config("spark.sql.session.timeZone", "UTC")
                .config("spark.ui.enabled", "false")
                .getOrCreate();
        spark.sparkContext().setLogLevel("WARN");
    }

    @AfterAll
    static void tearDown() {
        if (spark != null) {
            spark.stop();
        }
    }

    private static StructType orderSchema() {
        return new StructType()
                .add("order_id", DataTypes.LongType)
                .add("user_id", DataTypes.StringType)
                .add("product_id", DataTypes.LongType)
                .add("amount", DataTypes.createDecimalType(18, 2))
                .add("status", DataTypes.IntegerType)
                .add("create_time", DataTypes.TimestampType)
                .add("update_time", DataTypes.TimestampType)
                .add("etl_time", DataTypes.TimestampType)
                .add("op", DataTypes.StringType);
    }

    @Test
    void aggregateShouldGroupByDateAndProductAndExcludeDelete() {
        Timestamp t = Timestamp.valueOf("2026-12-14 10:00:00");
        List<Row> rows = Arrays.asList(
                RowFactory.create(1001L, "U001", 2001L, new BigDecimal("200.00"), 1, t, t, t, "c"),
                RowFactory.create(1002L, "U002", 2002L, new BigDecimal("350.00"), 1, t, t, t, "c"),
                RowFactory.create(1003L, "U003", 2001L, new BigDecimal("150.00"), 1, t, t, t, "u"),
                // 删除事件：必须被排除
                RowFactory.create(1004L, "U001", 2001L, new BigDecimal("999.00"), 4, t, t, t, "d"));
        Dataset<Row> orders = spark.createDataFrame(rows, orderSchema());

        List<Row> result = DailySummaryAggregator.aggregate(orders).collectAsList();
        assertEquals(2, result.size());

        // 列序：stat_date,product_id,order_count,total_amount,avg_amount,user_count,update_time
        Row p2001 = result.stream().filter(r -> r.getLong(1) == 2001L).findFirst().orElseThrow();
        assertEquals(Date.valueOf("2026-12-14"), p2001.getDate(0));
        assertEquals(2L, p2001.getLong(2));
        assertEquals(0, new BigDecimal("350.00").compareTo(p2001.getDecimal(3)));
        assertEquals(0, new BigDecimal("175.00").compareTo(p2001.getDecimal(4)));
        assertEquals(2L, p2001.getLong(5));

        Row p2002 = result.stream().filter(r -> r.getLong(1) == 2002L).findFirst().orElseThrow();
        assertEquals(1L, p2002.getLong(2));
        assertEquals(0, new BigDecimal("350.00").compareTo(p2002.getDecimal(3)));
        assertEquals(1L, p2002.getLong(5));
    }

    @Test
    void filterDateRangeShouldFilterByCreateTime() {
        Timestamp day1 = Timestamp.valueOf("2026-12-13 09:00:00");
        Timestamp day2 = Timestamp.valueOf("2026-12-14 10:00:00");
        List<Row> rows = Arrays.asList(
                RowFactory.create(1001L, "U001", 2001L, new BigDecimal("200.00"), 1, day1, day1, day1, "c"),
                RowFactory.create(1002L, "U002", 2002L, new BigDecimal("350.00"), 1, day2, day2, day2, "c"));
        Dataset<Row> orders = spark.createDataFrame(rows, orderSchema());

        Dataset<Row> filtered = DailySummaryAggregator.filterDateRange(orders, "2026-12-14", "2026-12-14");
        List<Row> result = filtered.collectAsList();
        assertEquals(1, result.size());
        assertEquals(1002L, result.get(0).getLong(0));

        // 边界为空则不过滤
        assertEquals(2, DailySummaryAggregator.filterDateRange(orders, null, null).count());
        assertTrue(DailySummaryAggregator.filterDateRange(orders, "2026-12-13", null).count() == 2);
    }
}