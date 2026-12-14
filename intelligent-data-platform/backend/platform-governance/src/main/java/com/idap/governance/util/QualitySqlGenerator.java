package com.idap.governance.util;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.governance.entity.DeQualityRule;

import java.math.BigDecimal;
import java.util.Locale;
import java.util.Set;

/**
 * Doris 聚合校验 SQL 生成器（契约 §9：按规则类型生成单行聚合检查 SQL）。
 *
 * <p>输出统一两列：total_count（总行数）、pass_count（通过行数）；
 * fail_count = total - pass，即错误样本数。标识符白名单校验防注入，
 * 数值参数强制解析，正则参数转义单引号。</p>
 */
public final class QualitySqlGenerator {

    /** 支持的规则类型 */
    public static final Set<String> SUPPORTED_TYPES =
            Set.of("NOT_NULL", "UNIQUE", "GREATER_THAN", "LESS_THAN", "RANGE", "REGEX", "TIMELINESS");

    /** 标识符（库/表/列） */
    private static final String IDENTIFIER = "[A-Za-z0-9_]+";

    private QualitySqlGenerator() {
    }

    /**
     * 生成聚合校验 SQL。
     *
     * @param rule 质量规则（targetType=DORIS）
     */
    public static String generate(DeQualityRule rule) {
        String table = qualifiedTable(rule.getDatabaseName(), rule.getTableName());
        String column = requireColumn(rule);
        String type = rule.getRuleType() == null ? "" : rule.getRuleType().toUpperCase(Locale.ROOT);
        String expression = rule.getRuleExpression() == null ? "" : rule.getRuleExpression().trim();
        String predicate = switch (type) {
            // 非空率：COUNT(col) 即非 NULL 行数
            case "NOT_NULL" -> null;
            // 唯一率：COUNT(DISTINCT col)
            case "UNIQUE" -> null;
            case "GREATER_THAN" -> column + " > " + requireNumber(expression, "GREATER_THAN 阈值");
            case "LESS_THAN" -> column + " < " + requireNumber(expression, "LESS_THAN 阈值");
            case "RANGE" -> {
                String[] bounds = expression.split(",");
                if (bounds.length != 2) {
                    throw new BizException(ErrorCode.BAD_REQUEST,
                            "RANGE 参数须为 min,max，当前: " + expression);
                }
                yield column + " BETWEEN " + requireNumber(bounds[0], "RANGE 下界")
                        + " AND " + requireNumber(bounds[1], "RANGE 上界");
            }
            case "REGEX" -> {
                if (expression.isEmpty()) {
                    throw new BizException(ErrorCode.BAD_REQUEST, "REGEX 规则缺少正则表达式");
                }
                yield column + " REGEXP '" + expression.replace("'", "''") + "'";
            }
            case "TIMELINESS" -> {
                long minutes = requireNumber(expression, "TIMELINESS 分钟数").longValue();
                yield column + " >= NOW() - INTERVAL " + minutes + " MINUTE";
            }
            default -> throw new BizException(ErrorCode.BAD_REQUEST, "不支持的规则类型: " + type);
        };
        if ("NOT_NULL".equals(type)) {
            return "SELECT COUNT(*) AS total_count, COUNT(" + column + ") AS pass_count FROM " + table;
        }
        if ("UNIQUE".equals(type)) {
            return "SELECT COUNT(*) AS total_count, COUNT(DISTINCT " + column + ") AS pass_count FROM " + table;
        }
        return "SELECT COUNT(*) AS total_count, SUM(CASE WHEN " + predicate + " THEN 1 ELSE 0 END) AS pass_count FROM " + table;
    }

    /** 库.表 限定名（Doris 检查须带库） */
    public static String qualifiedTable(String database, String table) {
        if (!database.matches(IDENTIFIER) || !table.matches(IDENTIFIER)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "非法的表标识符: " + database + "." + table);
        }
        return "`" + database + "`.`" + table + "`";
    }

    /** 列校验（部分规则列必填） */
    private static String requireColumn(DeQualityRule rule) {
        String column = rule.getColumnName();
        if (column == null || !column.matches(IDENTIFIER)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "规则目标字段非法或缺失: " + column);
        }
        return "`" + column + "`";
    }

    /** 数值参数解析 */
    private static BigDecimal requireNumber(String value, String field) {
        try {
            return new BigDecimal(value.trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.BAD_REQUEST, field + " 须为数值，当前: " + value);
        }
    }
}
