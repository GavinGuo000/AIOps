package com.idap.batch;

import com.idap.batch.util.ArgsUtil;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 作业参数解析纯逻辑测试 */
class ArgsUtilTest {

    @Test
    void shouldParseKeyValueAndFlags() {
        ArgsUtil args = ArgsUtil.fromArgs(new String[]{
                "--start-date", "2026-12-01", "--end-date", "2026-12-10", "--skip-doris"});
        assertEquals("2026-12-01", args.get("start-date", null));
        assertEquals("2026-12-10", args.get("end-date", null));
        assertTrue(args.getBoolean("skip-doris", false));
        assertTrue(args.has("start-date"));
        assertFalse(args.has("missing"));
    }

    @Test
    void shouldFallbackToDefaultAndParseNumbers() {
        ArgsUtil args = ArgsUtil.fromArgs(new String[]{"--doris.batch.size", "500"});
        assertEquals(500, args.getInt("doris.batch.size", 10000));
        assertEquals(10000, args.getInt("absent", 10000));
        assertEquals("fallback", args.get("absent", "fallback"));
        assertFalse(args.getBoolean("absent", false));
    }

    @Test
    void requiredMissingShouldThrow() {
        ArgsUtil args = ArgsUtil.fromArgs(new String[]{});
        assertThrows(IllegalArgumentException.class, () -> args.getRequired("start-date"));
    }

    @Test
    void nonOptionArgsShouldBeIgnored() {
        ArgsUtil args = ArgsUtil.fromArgs(new String[]{"positional", "--k", "v"});
        assertEquals("v", args.get("k", null));
        assertFalse(args.has("positional"));
    }
}