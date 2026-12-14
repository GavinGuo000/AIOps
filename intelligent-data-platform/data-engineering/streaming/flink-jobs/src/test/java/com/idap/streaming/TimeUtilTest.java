package com.idap.streaming;

import com.idap.streaming.util.TimeUtil;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * 时间解析测试：ISO / 空格分隔 / epoch 毫秒 / 非法输入。
 */
class TimeUtilTest {

    @Test
    void 解析ISO格式() {
        LocalDateTime t = TimeUtil.parseFlexible("2026-12-14T10:00:00");
        assertNotNull(t);
        assertEquals(10, t.getHour());
    }

    @Test
    void 解析空格分隔格式() {
        LocalDateTime t = TimeUtil.parseFlexible("2026-12-14 10:00:00");
        assertNotNull(t);
        assertEquals(14, t.getDayOfMonth());
    }

    @Test
    void 解析带毫秒格式() {
        assertNotNull(TimeUtil.parseFlexible("2026-12-14T10:00:00.123"));
    }

    @Test
    void 解析epoch毫秒() {
        // 原生 Debezium 数值时间戳
        assertNotNull(TimeUtil.parseFlexible("1797230430000"));
    }

    @Test
    void 非法输入返回null() {
        assertNull(TimeUtil.parseFlexible("not-a-time"));
        assertNull(TimeUtil.parseFlexible(null));
        assertNull(TimeUtil.parseFlexible(""));
    }

    @Test
    void 统计日期按UTC计算() {
        assertEquals("1970-01-01", TimeUtil.statDateOf(0L));
        assertEquals("1970-01-02", TimeUtil.statDateOf(86400_000L));
    }

    @Test
    void 毫秒与字符串互转() {
        long millis = TimeUtil.toEpochMillis("2026-12-14T10:00:00");
        assertEquals("2026-12-14T10:00:00", TimeUtil.formatMillis(millis));
    }
}
