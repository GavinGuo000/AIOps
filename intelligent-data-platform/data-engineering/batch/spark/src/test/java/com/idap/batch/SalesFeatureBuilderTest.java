package com.idap.batch;

import com.idap.batch.feature.SalesFeatureBuilder;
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
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * 特征构建测试：商品 2001 在 2026-12-01..10 每日销售额 100.00、订单数 1。
 * 验证 lag/rolling（不含当日，防标签泄漏）、日历特征与空窗补 0。
 */
class SalesFeatureBuilderTest {

    private static SparkSession spark;

    @BeforeAll
    static void setUp() {
        spark = SparkSession.builder()
                .appName("SalesFeatureBuilderTest")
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

    private static StructType dailySchema() {
        return new StructType()
                .add("stat_date", DataTypes.DateType)
                .add("product_id", DataTypes.LongType)
                .add("order_count", DataTypes.LongType)
                .add("total_amount", DataTypes.createDecimalType(18, 2))
                .add("avg_amount", DataTypes.createDecimalType(18, 2))
                .add("user_count", DataTypes.LongType)
                .add("update_time", DataTypes.TimestampType);
    }

    private static Dataset<Row> tenDaysDaily() {
        Timestamp now = Timestamp.valueOf("2026-12-14 00:00:00");
        List<Row> rows = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            rows.add(RowFactory.create(Date.valueOf(LocalDate.of(2026, 12, i)),
                    2001L, 1L, new BigDecimal("100.00"), new BigDecimal("100.00"), 1L, now));
        }
        return spark.createDataFrame(rows, dailySchema());
    }

    @Test
    void featuresOnEighthDayShouldUseHistoryOnly() {
        Dataset<Row> features = SalesFeatureBuilder.build(tenDaysDaily());
        // 列序：stat_date,product_id,lag_1d_amount,lag_7d_amount,rolling_7d_amount,
        //       rolling_7d_order_count,rolling_7d_avg_amount,rolling_30d_amount,
        //       rolling_30d_order_count,day_of_week,day_of_month,is_weekend,target_amount,update_time
        Row dec8 = features.filter("stat_date = '2026-12-08'").collectAsList().get(0);

        assertEquals(0, new BigDecimal("100.00").compareTo(dec8.getDecimal(2)));   // lag_1d
        assertEquals(0, new BigDecimal("100.00").compareTo(dec8.getDecimal(3)));   // lag_7d（12-01）
        assertEquals(0, new BigDecimal("700.00").compareTo(dec8.getDecimal(4)));   // rolling_7d：12-01..07
        assertEquals(7L, dec8.getLong(5));                                          // rolling_7d_order_count
        assertEquals(0, new BigDecimal("100.00").compareTo(dec8.getDecimal(6)));   // rolling_7d_avg
        assertEquals(0, new BigDecimal("700.00").compareTo(dec8.getDecimal(7)));   // rolling_30d
        assertEquals(7L, dec8.getLong(8));
        assertEquals(2, dec8.getInt(9));    // 2026-12-08 周二（ISO 1=周一）
        assertEquals(8, dec8.getInt(10));   // day_of_month
        assertEquals(0, dec8.getInt(11));   // is_weekend
        assertEquals(0, new BigDecimal("100.00").compareTo(dec8.getDecimal(12))); // target_amount
    }

    @Test
    void firstDayShouldHaveNullLagAndZeroRolling() {
        Dataset<Row> features = SalesFeatureBuilder.build(tenDaysDaily());
        Row dec1 = features.filter("stat_date = '2026-12-01'").collectAsList().get(0);

        assertNull(dec1.get(2));  // lag_1d 无历史
        assertNull(dec1.get(3));  // lag_7d 无历史
        assertEquals(0, new BigDecimal("0.00").compareTo(dec1.getDecimal(4))); // rolling 空窗补 0
        assertEquals(0L, dec1.getLong(5));
        assertEquals(0, new BigDecimal("0.00").compareTo(dec1.getDecimal(6)));
        assertEquals(2, dec1.getInt(9));  // 2026-12-01 周二
        assertEquals(0, dec1.getInt(11));
    }

    @Test
    void weekendFlagShouldMatchIsoCalendar() {
        Dataset<Row> features = SalesFeatureBuilder.build(tenDaysDaily());
        // 2026-12-05 周六、2026-12-06 周日
        Row sat = features.filter("stat_date = '2026-12-05'").collectAsList().get(0);
        Row sun = features.filter("stat_date = '2026-12-06'").collectAsList().get(0);
        assertEquals(6, sat.getInt(9));
        assertEquals(1, sat.getInt(11));
        assertEquals(7, sun.getInt(9));
        assertEquals(1, sun.getInt(11));
    }
}