package com.idap.ingestion.service;

import com.idap.common.exception.BizException;
import com.idap.ingestion.dto.SourceColumnMeta;
import com.idap.ingestion.entity.DeDataTask;
import org.junit.jupiter.api.Test;

import java.sql.Types;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * CDC SQL 生成器单元测试（纯逻辑，不依赖外部服务）。
 */
class CdcSqlGeneratorTest {

    private final CdcSqlGenerator generator = new CdcSqlGenerator();

    /** 构造 shop.orders 示例字段 */
    private List<SourceColumnMeta> orderColumns() {
        return List.of(
                new SourceColumnMeta("order_id", Types.BIGINT, 19, 0, true),
                new SourceColumnMeta("user_id", Types.VARCHAR, 64, 0, false),
                new SourceColumnMeta("product_id", Types.BIGINT, 19, 0, false),
                new SourceColumnMeta("amount", Types.DECIMAL, 18, 2, false),
                new SourceColumnMeta("status", Types.INTEGER, 10, 0, false),
                new SourceColumnMeta("create_time", Types.TIMESTAMP, 19, 0, false));
    }

    private DeDataTask sampleTask() {
        DeDataTask task = new DeDataTask();
        task.setId(100L);
        task.setName("orders-cdc");
        task.setSourceDatabase("shop");
        task.setSourceTable("orders");
        task.setTargetTopic("ods.orders");
        task.setParallelism(2);
        task.setCheckpointIntervalMs(60000L);
        return task;
    }

    @Test
    void generateShouldProduceCheckpointSourceSinkInsert() {
        List<String> statements = generator.generate(
                sampleTask(), "mysql", 3306, "cdc", "cdc_pwd", orderColumns(), "kafka:9092");
        // 5 条 SET + 源表 + sink 表 + INSERT
        assertEquals(8, statements.size());
        String joined = String.join("\n", statements);
        assertTrue(joined.contains("'execution.checkpointing.mode' = 'EXACTLY_ONCE'"),
                "必须启用精确一次 checkpoint（断点恢复依赖 binlog 位点）");
        assertTrue(joined.contains("'connector' = 'mysql-cdc'"));
        assertTrue(joined.contains("'format' = 'debezium-json'"));
        assertTrue(joined.contains("'topic' = 'ods.orders'"));
        assertTrue(joined.contains("PRIMARY KEY (`order_id`) NOT ENFORCED"));
        assertTrue(joined.contains("'sink.delivery-guarantee' = 'exactly-once'"));
        assertTrue(statements.get(7).startsWith("INSERT INTO kafka_sink SELECT"));
    }

    @Test
    void generateShouldMapDecimalPrecisionAndTimestamp() {
        List<String> statements = generator.generate(
                sampleTask(), "mysql", 3306, "cdc", "pwd", orderColumns(), "kafka:9092");
        String sourceDdl = statements.get(5);
        assertTrue(sourceDdl.contains("`amount` DECIMAL(18,2)"), "DECIMAL 精度必须保留");
        assertTrue(sourceDdl.contains("`create_time` TIMESTAMP(3)"));
        assertTrue(sourceDdl.contains("`order_id` BIGINT"));
    }

    @Test
    void generateShouldUseConfigServerIdAndStartupMode() {
        DeDataTask task = sampleTask();
        task.setStartupMode("latest-offset");
        task.setConfigJson("{\"serverId\":\"5500-5510\"}");
        List<String> statements = generator.generate(
                task, "mysql", 3306, "cdc", "pwd", orderColumns(), "kafka:9092");
        String sourceDdl = String.join("\n", statements);
        assertTrue(sourceDdl.contains("'server-id' = '5500-5510'"));
        assertTrue(sourceDdl.contains("'scan.startup.mode' = 'latest-offset'"));
    }

    @Test
    void generateShouldRejectEmptyColumns() {
        assertThrows(BizException.class, () -> generator.generate(
                sampleTask(), "mysql", 3306, "cdc", "pwd", List.of(), "kafka:9092"));
    }

    @Test
    void flinkTypeShouldMapCommonJdbcTypes() {
        assertEquals("BIGINT", generator.flinkType(new SourceColumnMeta("a", Types.BIGINT, 19, 0, false)));
        assertEquals("BOOLEAN", generator.flinkType(new SourceColumnMeta("a", Types.BIT, 1, 0, false)));
        assertEquals("STRING", generator.flinkType(new SourceColumnMeta("a", Types.LONGTEXT, 0, 0, false)));
        assertEquals("BYTES", generator.flinkType(new SourceColumnMeta("a", Types.BLOB, 0, 0, false)));
        // DECIMAL 精度超上限 38 时截断
        assertEquals("DECIMAL(38,10)", generator.flinkType(new SourceColumnMeta("a", Types.DECIMAL, 50, 10, false)));
    }
}
