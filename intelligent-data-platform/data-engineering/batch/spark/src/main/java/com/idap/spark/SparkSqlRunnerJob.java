package com.idap.spark;

import com.idap.batch.util.ArgsUtil;
import com.idap.batch.util.SparkSessionFactory;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.SparkSession;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 通用 Spark SQL 运行器作业（供后端 lakehouse 维护 / scheduler 经
 * Standalone REST 6066 或 spark-submit 提交）。
 *
 * 功能：读取 SQL 文件（文件系统路径或 classpath: 资源），渲染 ${KEY} 模板变量，
 * 逐条执行（支持 CALL system.rewrite_data_files 等 Iceberg 维护语句、
 * CREATE/INSERT/SELECT/SET），输出每条语句的结果预览与耗时。
 *
 * 参数：
 *   --sql-file <path>      必填；文件系统路径（如 /opt/spark-jobs/sql/maintenance/01_rewrite_data_files.sql）
 *                          或 classpath: 前缀读取 jar 内置资源（如 classpath:sql/maintenance/01_rewrite_data_files.sql）
 *   --var KEY=VALUE        可重复；模板占位符替换（CATALOG 缺省 iceberg）
 *   --catalog-uri <uri>    可选；等价 --iceberg.uri（Iceberg JdbcCatalog 覆盖）
 *   --warehouse <path>     可选；等价 --iceberg.warehouse
 *   --preview-rows <n>     可选；结果预览行数，默认 20
 *   其余 Iceberg/MinIO/master 参数与 SparkSessionFactory 一致（--iceberg.* / --s3.* / --spark.master）
 *
 * 退出码：0 全部成功；1 语句执行失败（fail-fast，打印失败语句序号与原因）；
 *         2 参数/文件/模板变量错误。
 */
public class SparkSqlRunnerJob {

    public static void main(String[] args) {
        System.exit(run(args));
    }

    /** 作业主体（返回退出码，便于单元测试；main 中 System.exit） */
    static int run(String[] args) {
        ArgsUtil params;
        List<String> statements;
        try {
            params = ArgsUtil.fromArgs(normalizeArgs(args));
            Map<String, String> vars = parseVars(args);
            // catalog 名与 SparkSessionFactory 注册的 spark.sql.catalog.iceberg 一致
            vars.putIfAbsent("CATALOG", "iceberg");

            String sqlFile = params.getRequired("sql-file");
            String script = readScript(sqlFile);
            // 先 parse 去注释再 render，避免模板头部注释中的占位符说明触发缺失误报
            List<String> raw = SqlScriptParser.parse(script);
            statements = new ArrayList<>();
            for (String stmt : raw) {
                statements.add(SqlScriptParser.render(stmt, vars));
            }
            if (statements.isEmpty()) {
                System.err.println("[sql-runner] SQL 文件无有效语句: " + sqlFile);
                return 2;
            }
            System.out.println("[sql-runner] 加载 " + sqlFile + "，共 " + statements.size() + " 条语句");
        } catch (IllegalArgumentException e) {
            System.err.println("[sql-runner] 参数/模板错误: " + e.getMessage());
            return 2;
        } catch (IOException e) {
            System.err.println("[sql-runner] SQL 文件读取失败: " + e.getMessage());
            return 2;
        }

        SparkSession spark = null;
        long jobStart = System.currentTimeMillis();
        try {
            spark = SparkSessionFactory.create("IDAP-SparkSqlRunner", params);
            int previewRows = params.getInt("preview-rows", 20);
            executeStatements(spark, statements, previewRows);
            System.out.println("[sql-runner] 全部 " + statements.size() + " 条语句执行成功，总耗时 "
                    + (System.currentTimeMillis() - jobStart) + " ms");
            return 0;
        } catch (Exception e) {
            System.err.println("[sql-runner] 执行失败（exit 1）: " + e.getMessage());
            return 1;
        } finally {
            if (spark != null) {
                spark.stop();
            }
        }
    }

    /**
     * 逐条执行语句：打印序号/SQL 预览/耗时；有结果集的语句（SELECT/SHOW/CALL 等）
     * 预览前 previewRows 行（show 内部 take，不触发全量计算）。
     * 任一语句失败立即抛出（fail-fast），由 run 转为退出码 1。
     */
    static void executeStatements(SparkSession spark, List<String> statements, int previewRows) {
        for (int i = 0; i < statements.size(); i++) {
            String stmt = statements.get(i);
            String label = "#" + (i + 1) + "/" + statements.size();
            System.out.println("[sql-runner] " + label + " 执行: " + preview(stmt));
            long start = System.currentTimeMillis();
            try {
                Dataset<Row> result = spark.sql(stmt);
                boolean hasResultSet = result.columns().length > 0;
                if (hasResultSet) {
                    result.show(previewRows, false);
                }
                System.out.println("[sql-runner] " + label + " 成功，耗时 "
                        + (System.currentTimeMillis() - start) + " ms"
                        + (hasResultSet ? "（结果预览见上方）" : "（无结果集）"));
            } catch (Exception e) {
                System.err.println("[sql-runner] " + label + " 失败，耗时 "
                        + (System.currentTimeMillis() - start) + " ms，语句: " + preview(stmt));
                throw new RuntimeException("第 " + (i + 1) + " 条语句执行失败: " + e.getMessage(), e);
            }
        }
    }

    /** 读取 SQL 脚本：classpath: 前缀走 jar 资源，否则按文件系统路径（UTF-8） */
    static String readScript(String location) throws IOException {
        if (location.startsWith("classpath:")) {
            String resource = location.substring("classpath:".length());
            try (InputStream in = SparkSqlRunnerJob.class.getClassLoader().getResourceAsStream(resource)) {
                if (in == null) {
                    throw new IOException("classpath 资源不存在: " + resource);
                }
                return new String(in.readAllBytes(), StandardCharsets.UTF_8);
            }
        }
        return Files.readString(Path.of(location), StandardCharsets.UTF_8);
    }

    /** 参数别名归一化：--catalog-uri → --iceberg.uri，--warehouse → --iceberg.warehouse */
    static String[] normalizeArgs(String[] args) {
        String[] normalized = args.clone();
        for (int i = 0; i < normalized.length; i++) {
            if ("--catalog-uri".equals(normalized[i])) {
                normalized[i] = "--iceberg.uri";
            } else if ("--warehouse".equals(normalized[i])) {
                normalized[i] = "--iceberg.warehouse";
            }
        }
        return normalized;
    }

    /** 解析可重复的 --var KEY=VALUE（后传覆盖先传）；格式非法抛 IllegalArgumentException */
    static Map<String, String> parseVars(String[] args) {
        Map<String, String> vars = new LinkedHashMap<>();
        for (int i = 0; i < args.length - 1; i++) {
            if ("--var".equals(args[i])) {
                String pair = args[i + 1];
                int eq = pair.indexOf('=');
                if (eq <= 0) {
                    throw new IllegalArgumentException("--var 需要 KEY=VALUE 形式: " + pair);
                }
                vars.put(pair.substring(0, eq), pair.substring(eq + 1));
                i++;
            }
        }
        return vars;
    }

    /** SQL 单行预览（压缩空白，截断 160 字符） */
    private static String preview(String sql) {
        String oneLine = sql.replaceAll("\\s+", " ").trim();
        return oneLine.length() <= 160 ? oneLine : oneLine.substring(0, 160) + "...";
    }
}