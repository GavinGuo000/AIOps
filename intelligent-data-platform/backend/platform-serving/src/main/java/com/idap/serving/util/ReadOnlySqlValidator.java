package com.idap.serving.util;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;

import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Doris 只读 SQL 轻量校验器（契约 §8：SQL 执行强制 SELECT 校验+LIMIT+超时）。
 *
 * <p>Java 侧为轻量预处理：去注释 → 首关键字白名单（SELECT/SHOW/DESC/DESCRIBE/EXPLAIN/WITH）→
 * 禁多语句（分号仅允许结尾）→ DDL/DML 关键字黑名单。
 * 智能问数链路在 ai-api 侧另有 sqlglot AST 强校验（只读+表/字段权限），二者互补：
 * 本类保护 /serving/query 直连通道，ai 侧保护 NL2SQL 生成结果。</p>
 */
public final class ReadOnlySqlValidator {

    /** 允许的首关键字（只读语句） */
    private static final Set<String> ALLOWED_FIRST_KEYWORDS =
            Set.of("SELECT", "SHOW", "DESC", "DESCRIBE", "EXPLAIN", "WITH");

    /** DDL/DML/管理类关键字黑名单（词边界匹配，防止绕过） */
    private static final Pattern FORBIDDEN_KEYWORDS = Pattern.compile(
            "\\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|REPLACE|GRANT|REVOKE|"
                    + "LOAD|CALL|MERGE|KILL|SHUTDOWN|OUTFILE|BUCKETS|SET)\\b",
            Pattern.CASE_INSENSITIVE);

    /** 顶层 LIMIT 子句（末尾，可带偏移） */
    private static final Pattern LIMIT_CLAUSE =
            Pattern.compile("\\bLIMIT\\s+(\\d+)(\\s*,\\s*\\d+|\\s+OFFSET\\s+\\d+)?\\s*$",
                    Pattern.CASE_INSENSITIVE);

    /** 块注释 */
    private static final Pattern BLOCK_COMMENT = Pattern.compile("/\\*.*?\\*/", Pattern.DOTALL);

    /** 行注释（-- 或 # 到行尾） */
    private static final Pattern LINE_COMMENT = Pattern.compile("(--|#)[^\\n]*");

    private ReadOnlySqlValidator() {
    }

    /**
     * 校验只读并返回规范化 SQL（去注释、去结尾分号、压缩空白）。
     * 违规抛 40000（调用方记 REJECTED 查询日志）。
     */
    public static String validateReadOnly(String sql) {
        if (sql == null || sql.isBlank()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "SQL 不能为空");
        }
        String stripped = stripComments(sql).trim();
        if (stripped.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "SQL 无有效语句");
        }
        // 禁多语句：去注释后除结尾外不得出现分号
        String withoutTrailing = stripped.endsWith(";")
                ? stripped.substring(0, stripped.length() - 1) : stripped;
        if (withoutTrailing.contains(";")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "禁止多语句执行");
        }
        String firstKeyword = withoutTrailing.split("\\s+", 2)[0].toUpperCase();
        if (!ALLOWED_FIRST_KEYWORDS.contains(firstKeyword)) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "仅允许只读语句（SELECT/SHOW/DESC/EXPLAIN），当前: " + firstKeyword);
        }
        Matcher forbidden = FORBIDDEN_KEYWORDS.matcher(withoutTrailing);
        if (forbidden.find()) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "SQL 含禁止关键字: " + forbidden.group().toUpperCase());
        }
        return withoutTrailing.replaceAll("\\s+", " ").trim();
    }

    /**
     * 强制 LIMIT（仅 SELECT/WITH 需要；SHOW/DESC 结果集天然很小）：
     * 无 LIMIT 则追加；已有 LIMIT 超过上限则改写为上限，防止全表拉取。
     */
    public static String enforceLimit(String sql, int maxRows) {
        String firstKeyword = sql.split("\\s+", 2)[0].toUpperCase();
        if (!"SELECT".equals(firstKeyword) && !"WITH".equals(firstKeyword)) {
            return sql;
        }
        Matcher matcher = LIMIT_CLAUSE.matcher(sql);
        if (matcher.find()) {
            long declared = Long.parseLong(matcher.group(1));
            if (declared <= maxRows) {
                return sql;
            }
            // 超限改写：保留偏移形态 LIMIT maxRows[, offset]
            String suffix = matcher.group(2) == null ? "" : matcher.group(2);
            return sql.substring(0, matcher.start()) + "LIMIT " + maxRows + suffix;
        }
        return sql + " LIMIT " + maxRows;
    }

    /** 去除块注释与行注释（轻量实现，字符串字面量内的 -- 等极端场景由 ai 侧 AST 校验兜底） */
    private static String stripComments(String sql) {
        String result = BLOCK_COMMENT.matcher(sql).replaceAll(" ");
        return LINE_COMMENT.matcher(result).replaceAll(" ");
    }
}
