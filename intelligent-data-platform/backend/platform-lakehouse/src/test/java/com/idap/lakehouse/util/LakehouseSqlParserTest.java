package com.idap.lakehouse.util;

import com.idap.common.exception.BizException;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 湖仓 SELECT 解析单元测试（仅允许单表投影查询，契约 §9）。
 */
class LakehouseSqlParserTest {

    @Test
    void selectAllShouldParse() {
        LakehouseSqlParser.ParsedSelect parsed =
                LakehouseSqlParser.parseSelect("SELECT * FROM dwd.order_detail");
        assertTrue(parsed.selectAll());
        assertEquals("dwd", parsed.namespace());
        assertEquals("order_detail", parsed.table());
    }

    @Test
    void selectColumnsWithLimitShouldParse() {
        LakehouseSqlParser.ParsedSelect parsed = LakehouseSqlParser.parseSelect(
                "SELECT order_id, amount FROM dwd.order_detail LIMIT 50;");
        assertEquals(List.of("order_id", "amount"), parsed.columns());
        assertEquals(50, parsed.limit());
    }

    @Test
    void commentsShouldBeStripped() {
        LakehouseSqlParser.ParsedSelect parsed = LakehouseSqlParser.parseSelect(
                "/* 预览 */ SELECT * FROM ads.sales_features -- 行尾");
        assertEquals("ads", parsed.namespace());
    }

    @Test
    void dmlShouldBeRejected() {
        assertThrows(BizException.class,
                () -> LakehouseSqlParser.parseSelect("DELETE FROM dwd.order_detail"));
        assertThrows(BizException.class,
                () -> LakehouseSqlParser.parseSelect("INSERT INTO t SELECT * FROM s"));
    }

    @Test
    void complexQueryShouldBeRejected() {
        // WHERE/JOIN/聚合不支持（引导走 Doris/Spark）
        assertThrows(BizException.class, () -> LakehouseSqlParser.parseSelect(
                "SELECT * FROM dwd.order_detail WHERE amount > 10"));
        assertThrows(BizException.class, () -> LakehouseSqlParser.parseSelect(
                "SELECT COUNT(*) FROM dwd.order_detail"));
        assertThrows(BizException.class, () -> LakehouseSqlParser.parseSelect(
                "SELECT a.id FROM dwd.a JOIN dwd.b ON a.id = b.id"));
    }

    @Test
    void unqualifiedTableShouldBeRejected() {
        BizException e = assertThrows(BizException.class,
                () -> LakehouseSqlParser.parseSelect("SELECT * FROM order_detail"));
        assertEquals(40000, e.getCode());
    }

    @Test
    void multiStatementShouldBeRejected() {
        assertThrows(BizException.class,
                () -> LakehouseSqlParser.parseSelect("SELECT 1 FROM a.b; SELECT 2 FROM c.d"));
    }
}
