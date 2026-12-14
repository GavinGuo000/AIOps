package com.idap.lakehouse.util;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 湖仓查询轻量解析器（契约 §9 POST /lakehouse/query 仅允许 SELECT）。
 *
 * <p>Java 侧无 SQL 引擎依赖，湖仓查询实现为「单表投影扫描」：
 * 仅接受 {@code SELECT cols FROM namespace.table [LIMIT n]}，
 * 由 Iceberg TableScan + Parquet 读取执行（复用 serving 的只读校验思路：
 * 首关键字白名单 + 禁多语句 + 去注释）。WHERE/JOIN/聚合等复杂分析
 * 引导走 Doris（serving）或 Spark 作业，明确拒绝而非假执行。</p>
 */
public final class LakehouseSqlParser {

    /** 单表投影 SELECT（namespace.table 必填） */
    private static final Pattern SELECT_PATTERN = Pattern.compile(
            "^SELECT\\s+(.+?)\\s+FROM\\s+([A-Za-z0-9_]+)\\.([A-Za-z0-9_]+)(?:\\s+LIMIT\\s+(\\d+))?\\s*$",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    /** 标识符列（逗号分隔） */
    private static final Pattern COLUMN_LIST = Pattern.compile(
            "^[A-Za-z0-9_]+(\\s*,\\s*[A-Za-z0-9_]+)*$");

    private static final Pattern BLOCK_COMMENT = Pattern.compile("/\\*.*?\\*/", Pattern.DOTALL);

    private static final Pattern LINE_COMMENT = Pattern.compile("(--|#)[^\\n]*");

    private LakehouseSqlParser() {
    }

    /** 解析结果 */
    public record ParsedSelect(List<String> columns, String namespace, String table, Integer limit) {

        /** 是否 SELECT * */
        public boolean selectAll() {
            return columns.isEmpty();
        }
    }

    /**
     * 解析并校验湖仓 SELECT；违规抛 40000。
     */
    public static ParsedSelect parseSelect(String sql) {
        if (sql == null || sql.isBlank()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "SQL 不能为空");
        }
        String stripped = LINE_COMMENT.matcher(BLOCK_COMMENT.matcher(sql).replaceAll(" "))
                .replaceAll(" ").trim();
        String withoutTrailing = stripped.endsWith(";")
                ? stripped.substring(0, stripped.length() - 1) : stripped;
        if (withoutTrailing.contains(";")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "禁止多语句执行");
        }
        Matcher matcher = SELECT_PATTERN.matcher(withoutTrailing.replaceAll("\\s+", " ").trim());
        if (!matcher.matches()) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "湖仓查询仅支持 SELECT cols FROM namespace.table [LIMIT n]"
                            + "（复杂分析请使用 Doris 查询或 Spark 作业）");
        }
        String columnsPart = matcher.group(1).trim();
        List<String> columns = new ArrayList<>();
        if (!"*".equals(columnsPart)) {
            if (!COLUMN_LIST.matcher(columnsPart).matches()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "不支持的列表达式: " + columnsPart);
            }
            for (String column : columnsPart.split(",")) {
                columns.add(column.trim());
            }
        }
        return new ParsedSelect(columns, matcher.group(2), matcher.group(3),
                matcher.group(4) == null ? null : Integer.parseInt(matcher.group(4)));
    }

    /** 首关键字（供只读预检日志/提示） */
    public static String firstKeyword(String sql) {
        return sql == null ? "" : sql.trim().split("\\s+", 2)[0].toUpperCase(Locale.ROOT);
    }
}
