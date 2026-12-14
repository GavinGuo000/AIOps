package com.idap.streaming;

import com.idap.streaming.util.DebeziumParser;
import org.junit.jupiter.api.Test;

import java.io.IOException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * Debezium 信封解析测试（c/u/d/r、可选 source/ts_ms、非法报文）。
 */
class DebeziumParserTest {

    private static final String AFTER = "{\"order_id\":1001,\"user_id\":\"U001\",\"product_id\":2001,"
            + "\"amount\":200.00,\"status\":1,\"create_time\":\"2026-12-14T10:00:00\","
            + "\"update_time\":\"2026-12-14T10:00:00\"}";

    @Test
    void 解析insert信封() throws IOException {
        DebeziumParser.RawChange change = DebeziumParser.parse(
                "{\"before\":null,\"after\":" + AFTER + ",\"op\":\"c\"}");
        assertEquals("c", change.op);
        assertNull(change.before);
        assertNotNull(change.after);
        assertEquals(1001, change.after.get("order_id").asLong());
        // Flink debezium-json 不输出 source/ts_ms，解析必须兼容
        assertNull(change.tsMs);
    }

    @Test
    void 解析原生Debezium信封含source与tsMs() throws IOException {
        DebeziumParser.RawChange change = DebeziumParser.parse(
                "{\"before\":null,\"after\":" + AFTER + ",\"op\":\"r\","
                        + "\"source\":{\"db\":\"shop\",\"table\":\"orders\"},\"ts_ms\":1797230430000}");
        assertEquals("r", change.op);
        assertEquals(1797230430000L, change.tsMs);
    }

    @Test
    void delete取before镜像() throws IOException {
        DebeziumParser.RawChange change = DebeziumParser.parse(
                "{\"before\":" + AFTER + ",\"after\":null,\"op\":\"d\"}");
        assertEquals("d", change.op);
        assertNotNull(DebeziumParser.payload(change));
        assertEquals(1001, DebeziumParser.payload(change).get("order_id").asLong());
    }

    @Test
    void update取after镜像() throws IOException {
        DebeziumParser.RawChange change = DebeziumParser.parse(
                "{\"before\":" + AFTER + ",\"after\":" + AFTER + ",\"op\":\"u\"}");
        assertEquals("u", change.op);
        assertNotNull(DebeziumParser.payload(change));
    }

    @Test
    void 缺失op抛异常() {
        assertThrows(IOException.class, () -> DebeziumParser.parse("{\"after\":" + AFTER + "}"));
    }

    @Test
    void 非法op抛异常() {
        assertThrows(IOException.class, () -> DebeziumParser.parse(
                "{\"before\":null,\"after\":" + AFTER + ",\"op\":\"x\"}"));
    }

    @Test
    void 非法JSON抛异常() {
        assertThrows(IOException.class, () -> DebeziumParser.parse("not-a-json"));
    }
}
