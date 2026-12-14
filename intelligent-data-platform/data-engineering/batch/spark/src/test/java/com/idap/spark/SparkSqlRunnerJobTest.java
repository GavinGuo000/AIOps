package com.idap.spark;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * SparkSqlRunnerJob 测试：
 * - 参数归一化/变量解析为纯逻辑测试；
 * - 执行链路用本地 SparkSession（--spark.master local[2]，run 内部创建并停止），
 *   仅执行不依赖 Iceberg catalog 的语句（SELECT/临时视图/SET），不连接外部服务；
 * - jar 内置维护模板仅验证 读取→解析→渲染，不实际执行 CALL（需要 PG/MinIO）。
 */
class SparkSqlRunnerJobTest {

    @TempDir
    Path tempDir;

    private String writeSql(String content) throws IOException {
        Path file = tempDir.resolve("test.sql");
        Files.writeString(file, content);
        return file.toString();
    }

    @Test
    void runShouldExecuteStatementsAndReturnZero() throws IOException {
        String file = writeSql("-- 注释\nSELECT 1 AS a;\n"
                + "CREATE TEMPORARY VIEW v AS SELECT 2 AS b;\n"
                + "SELECT b FROM v;");
        int code = SparkSqlRunnerJob.run(new String[]{
                "--sql-file", file, "--spark.master", "local[2]", "--preview-rows", "5"});
        assertEquals(0, code);
    }

    @Test
    void runShouldReturnOneOnStatementFailure() throws IOException {
        String file = writeSql("SELECT 1;\nSELECT * FROM idap_no_such_table_xyz;");
        int code = SparkSqlRunnerJob.run(new String[]{
                "--sql-file", file, "--spark.master", "local[2]"});
        assertEquals(1, code);
    }

    @Test
    void runShouldReturnTwoOnMissingFileOrArg() {
        assertEquals(2, SparkSqlRunnerJob.run(new String[]{
                "--sql-file", tempDir.resolve("absent.sql").toString(), "--spark.master", "local[2]"}));
        assertEquals(2, SparkSqlRunnerJob.run(new String[]{"--spark.master", "local[2]"}));
    }

    @Test
    void runShouldRenderVarsAndFailOnUnresolved() throws IOException {
        String ok = writeSql("SELECT '${NAME}' AS n;");
        assertEquals(0, SparkSqlRunnerJob.run(new String[]{
                "--sql-file", ok, "--spark.master", "local[2]", "--var", "NAME=hello"}));

        String unresolved = writeSql("SELECT '${MISSING_VAR}' AS n;");
        assertEquals(2, SparkSqlRunnerJob.run(new String[]{
                "--sql-file", unresolved, "--spark.master", "local[2]"}));
    }

    @Test
    void normalizeArgsShouldMapAliases() {
        String[] normalized = SparkSqlRunnerJob.normalizeArgs(new String[]{
                "--catalog-uri", "jdbc:postgresql://pg:5432/iceberg_catalog",
                "--warehouse", "s3://warehouse/", "--sql-file", "a.sql"});
        assertArrayEquals(new String[]{
                "--iceberg.uri", "jdbc:postgresql://pg:5432/iceberg_catalog",
                "--iceberg.warehouse", "s3://warehouse/", "--sql-file", "a.sql"}, normalized);
    }

    @Test
    void parseVarsShouldCollectRepeatedPairs() {
        Map<String, String> vars = SparkSqlRunnerJob.parseVars(new String[]{
                "--var", "TABLE=dwd.order_detail", "--var", "RETAIN_LAST=5", "--var", "TABLE=dws.order_daily"});
        assertEquals("dws.order_daily", vars.get("TABLE")); // 后传覆盖先传
        assertEquals("5", vars.get("RETAIN_LAST"));
        assertThrows(IllegalArgumentException.class,
                () -> SparkSqlRunnerJob.parseVars(new String[]{"--var", "BAD_FORMAT"}));
    }

    @Test
    void classpathMaintenanceTemplatesShouldLoadParseAndRender() throws IOException {
        // 01 小文件合并
        String s1 = SparkSqlRunnerJob.readScript("classpath:sql/maintenance/01_rewrite_data_files.sql");
        List<String> stmts1 = SqlScriptParser.parse(s1);
        assertEquals(1, stmts1.size());
        String r1 = SqlScriptParser.render(stmts1.get(0), Map.of(
                "CATALOG", "iceberg", "TABLE", "dwd.order_detail", "TARGET_FILE_SIZE", "134217728"));
        assertTrue(r1.contains("CALL iceberg.system.rewrite_data_files("));

        // 02 快照过期
        String s2 = SparkSqlRunnerJob.readScript("classpath:sql/maintenance/02_expire_snapshots.sql");
        List<String> stmts2 = SqlScriptParser.parse(s2);
        assertEquals(1, stmts2.size());
        String r2 = SqlScriptParser.render(stmts2.get(0), Map.of(
                "CATALOG", "iceberg", "TABLE", "dwd.order_detail",
                "OLDER_THAN", "2026-12-07 00:00:00", "RETAIN_LAST", "5"));
        assertTrue(r2.contains("TIMESTAMP '2026-12-07 00:00:00'"));
        assertTrue(r2.contains("retain_last => 5"));

        // 03 孤儿文件清理
        String s3 = SparkSqlRunnerJob.readScript("classpath:sql/maintenance/03_remove_orphan_files.sql");
        List<String> stmts3 = SqlScriptParser.parse(s3);
        assertEquals(1, stmts3.size());
        String r3 = SqlScriptParser.render(stmts3.get(0), Map.of(
                "CATALOG", "iceberg", "TABLE", "dwd.order_detail",
                "ORPHAN_OLDER_THAN", "2026-12-11 00:00:00"));
        assertTrue(r3.contains("CALL iceberg.system.remove_orphan_files("));

        // classpath 资源不存在 → IOException
        assertThrows(IOException.class,
                () -> SparkSqlRunnerJob.readScript("classpath:sql/maintenance/99_absent.sql"));
    }
}