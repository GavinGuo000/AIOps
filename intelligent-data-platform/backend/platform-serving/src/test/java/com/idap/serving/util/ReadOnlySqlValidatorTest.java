package com.idap.serving.util;

import com.idap.common.exception.BizException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * Doris 只读 SQL 校验单元测试（契约 §8：强制 SELECT 校验+LIMIT）。
 */
class ReadOnlySqlValidatorTest {

    @Test
    void selectShouldPass() {
        assertEquals("SELECT * FROM ads_order_daily",
                ReadOnlySqlValidator.validateReadOnly("SELECT * FROM ads_order_daily;"));
    }

    @Test
    void showAndDescShouldPass() {
        assertEquals("SHOW TABLES", ReadOnlySqlValidator.validateReadOnly("  show tables "));
        assertEquals("DESC ads_order_detail",
                ReadOnlySqlValidator.validateReadOnly("describe ads_order_detail"));
    }

    @Test
    void commentsShouldBeStripped() {
        assertEquals("SELECT 1",
                ReadOnlySqlValidator.validateReadOnly("/* 头部注释 */ SELECT 1 -- 行尾注释"));
    }

    @Test
    void dmlShouldBeRejected() {
        BizException e = assertThrows(BizException.class,
                () -> ReadOnlySqlValidator.validateReadOnly("DELETE FROM ads_order_daily"));
        assertEquals(40000, e.getCode());
        assertThrows(BizException.class,
                () -> ReadOnlySqlValidator.validateReadOnly("SELECT * FROM t; DROP TABLE t"));
        assertThrows(BizException.class,
                () -> ReadOnlySqlValidator.validateReadOnly("SELECT * FROM t INTO OUTFILE '/tmp/x'"));
    }

    @Test
    void multiStatementShouldBeRejected() {
        BizException e = assertThrows(BizException.class,
                () -> ReadOnlySqlValidator.validateReadOnly("SELECT 1; SELECT 2"));
        assertEquals("禁止多语句执行", e.getMessage());
    }

    @Test
    void nonReadFirstKeywordShouldBeRejected() {
        assertThrows(BizException.class, () -> ReadOnlySqlValidator.validateReadOnly("UPDATE t SET a=1"));
        assertThrows(BizException.class, () -> ReadOnlySqlValidator.validateReadOnly("SET @x=1"));
    }

    @Test
    void enforceLimitShouldAppendWhenMissing() {
        assertEquals("SELECT * FROM t LIMIT 100",
                ReadOnlySqlValidator.enforceLimit("SELECT * FROM t", 100));
    }

    @Test
    void enforceLimitShouldKeepSmallerLimit() {
        assertEquals("SELECT * FROM t LIMIT 10",
                ReadOnlySqlValidator.enforceLimit("SELECT * FROM t LIMIT 10", 100));
    }

    @Test
    void enforceLimitShouldRewriteOversizedLimit() {
        assertEquals("SELECT * FROM t LIMIT 100",
                ReadOnlySqlValidator.enforceLimit("SELECT * FROM t LIMIT 999999", 100));
        assertEquals("SELECT * FROM t ORDER BY a LIMIT 100, 20",
                ReadOnlySqlValidator.enforceLimit("SELECT * FROM t ORDER BY a LIMIT 999999, 20", 100));
    }

    @Test
    void enforceLimitShouldSkipShow() {
        assertEquals("SHOW TABLES", ReadOnlySqlValidator.enforceLimit("SHOW TABLES", 100));
    }
}
