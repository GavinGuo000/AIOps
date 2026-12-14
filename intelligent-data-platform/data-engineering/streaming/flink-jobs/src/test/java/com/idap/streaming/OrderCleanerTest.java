package com.idap.streaming;

import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.util.DebeziumParser;
import com.idap.streaming.util.DirtyDataException;
import com.idap.streaming.util.OrderCleaner;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 订单清洗/类型转换测试：正常转换、脏数据判定（不得丢弃，必须携带原始报文）。
 */
class OrderCleanerTest {

    private static final String TOPIC = "ods.orders";

    private static String envelope(String afterJson, String op) {
        return "{\"before\":null,\"after\":" + afterJson + ",\"op\":\"" + op + "\"}";
    }

    private static final String VALID = "{\"order_id\":1001,\"user_id\":\"U001\",\"product_id\":2001,"
            + "\"amount\":200.00,\"status\":1,\"create_time\":\"2026-12-14T10:00:00\","
            + "\"update_time\":\"2026-12-14T10:00:00\"}";

    private static OrderEvent clean(String json, String op) throws Exception {
        return OrderCleaner.clean(DebeziumParser.parse(json), TOPIC, 0, 42L);
    }

    @Test
    void 正常清洗与类型转换() throws Exception {
        OrderEvent e = clean(envelope(VALID, "c"), "c");
        assertEquals(1001L, e.orderId);
        assertEquals("U001", e.userId);
        assertEquals(2001L, e.productId);
        assertEquals(new BigDecimal("200.00"), e.amount);
        assertEquals(1, e.status);
        assertEquals("2026-12-14T10:00:00", e.createTime);
        assertEquals("c", e.op);
        assertNotNull(e.etlTime);
    }

    @Test
    void 字符串数值兼容() throws Exception {
        String json = "{\"order_id\":\"1002\",\"user_id\":\"U002\",\"product_id\":\"2002\","
                + "\"amount\":\"350.00\",\"status\":\"1\",\"create_time\":\"2026-12-14 10:05:00\"}";
        OrderEvent e = clean(envelope(json, "u"), "u");
        assertEquals(1002L, e.orderId);
        assertEquals(new BigDecimal("350.00"), e.amount);
        // update_time 缺失回退 create_time
        assertEquals(e.createTime, e.updateTime);
    }

    @Test
    void delete事件使用before镜像() throws Exception {
        String json = "{\"before\":" + VALID + ",\"after\":null,\"op\":\"d\"}";
        OrderEvent e = clean(json, "d");
        assertEquals("d", e.op);
        assertEquals(1001L, e.orderId);
    }

    @Test
    void 金额缺失进入脏数据() {
        String json = "{\"order_id\":1001,\"user_id\":\"U001\",\"product_id\":2001,"
                + "\"status\":1,\"create_time\":\"2026-12-14T10:00:00\"}";
        DirtyDataException ex = assertThrows(DirtyDataException.class,
                () -> clean(envelope(json, "c"), "c"));
        assertEquals("VALIDATION_ERROR", ex.record.errorType);
        assertEquals(TOPIC, ex.record.sourceTopic);
        assertEquals(42L, ex.record.sourceOffset);
        assertTrue(ex.record.raw.contains("1001"));
        assertEquals(1001L, ex.record.orderId);
    }

    @Test
    void 负数金额进入脏数据() {
        String json = VALID.replace("200.00", "-1.00");
        DirtyDataException ex = assertThrows(DirtyDataException.class,
                () -> clean(envelope(json, "c"), "c"));
        assertTrue(ex.record.errorMessage.contains("负数"));
    }

    @Test
    void 非法时间进入脏数据() {
        String json = VALID.replace("2026-12-14T10:00:00", "not-a-time");
        assertThrows(DirtyDataException.class, () -> clean(envelope(json, "c"), "c"));
    }

    @Test
    void 空用户进入脏数据() {
        String json = VALID.replace("\"U001\"", "\"\"");
        assertThrows(DirtyDataException.class, () -> clean(envelope(json, "c"), "c"));
    }

    @Test
    void 缺失主键进入脏数据() {
        String json = "{\"user_id\":\"U001\",\"product_id\":2001,\"amount\":200.00,"
                + "\"status\":1,\"create_time\":\"2026-12-14T10:00:00\"}";
        DirtyDataException ex = assertThrows(DirtyDataException.class,
                () -> clean(envelope(json, "c"), "c"));
        assertNotNull(ex.record.raw);
    }
}
