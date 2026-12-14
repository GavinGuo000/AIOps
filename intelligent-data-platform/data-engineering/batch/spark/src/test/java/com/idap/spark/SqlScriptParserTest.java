package com.idap.spark;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** SQL 脚本解析/模板渲染纯逻辑测试（不依赖 Spark 与外部服务） */
class SqlScriptParserTest {

    @Test
    void shouldSplitMultipleStatements() {
        List<String> stmts = SqlScriptParser.parse("SELECT 1; SELECT 2;");
        assertEquals(List.of("SELECT 1", "SELECT 2"), stmts);
    }

    @Test
    void shouldStripLineAndBlockComments() {
        String script = "-- 头部注释; 含分号\nSELECT 1; /* 块注释; SELECT 99; */ SELECT 2";
        List<String> stmts = SqlScriptParser.parse(script);
        assertEquals(List.of("SELECT 1", "SELECT 2"), stmts);
    }

    @Test
    void shouldNotSplitInsideQuotes() {
        String script = "SELECT 'a;b', \"c;d\", `e;f`; SELECT 2;";
        List<String> stmts = SqlScriptParser.parse(script);
        assertEquals(2, stmts.size());
        assertEquals("SELECT 'a;b', \"c;d\", `e;f`", stmts.get(0));
    }

    @Test
    void shouldHandleEscapedQuotes() {
        // '' 双写转义与反斜杠转义内的分号不切分
        List<String> stmts = SqlScriptParser.parse("SELECT 'it''s;ok'; SELECT 'a\\';b'; SELECT 3;");
        assertEquals(3, stmts.size());
        assertEquals("SELECT 'it''s;ok'", stmts.get(0));
        assertEquals("SELECT 'a\\';b'", stmts.get(1));
    }

    @Test
    void shouldKeepCallStatementIntact() {
        String script = "CALL iceberg.system.rewrite_data_files(\n"
                + "    table => 'dwd.order_detail',\n"
                + "    options => map('target-file-size-bytes', '134217728')\n"
                + ");";
        List<String> stmts = SqlScriptParser.parse(script);
        assertEquals(1, stmts.size());
        assertTrue(stmts.get(0).startsWith("CALL iceberg.system.rewrite_data_files("));
        assertTrue(stmts.get(0).contains("map('target-file-size-bytes', '134217728')"));
    }

    @Test
    void shouldHandleTrailingStatementWithoutSemicolonAndEmptyScript() {
        assertEquals(List.of("SELECT 1"), SqlScriptParser.parse("SELECT 1"));
        assertTrue(SqlScriptParser.parse("").isEmpty());
        assertTrue(SqlScriptParser.parse("-- 只有注释\n/* 块 */").isEmpty());
        assertTrue(SqlScriptParser.parse(";;;").isEmpty());
    }

    @Test
    void renderShouldReplacePlaceholders() {
        String stmt = "CALL ${CATALOG}.system.expire_snapshots(table => '${TABLE}', retain_last => ${RETAIN_LAST})";
        String rendered = SqlScriptParser.render(stmt,
                Map.of("CATALOG", "iceberg", "TABLE", "dwd.order_detail", "RETAIN_LAST", "5"));
        assertEquals("CALL iceberg.system.expire_snapshots(table => 'dwd.order_detail', retain_last => 5)",
                rendered);
    }

    @Test
    void renderShouldFailOnUnresolvedPlaceholder() {
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
                () -> SqlScriptParser.render("CALL ${CATALOG}.system.rewrite_data_files(table => '${TABLE}')",
                        Map.of("CATALOG", "iceberg")));
        assertTrue(ex.getMessage().contains("TABLE"));
    }
}