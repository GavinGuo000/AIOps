package com.idap.streaming.quality;

import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.util.TimeUtil;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;

/**
 * 流式质量规则（契约 §11 规则类型的行级子集）。
 * UNIQUE 为集合级规则，由 Iceberg 主键 / Doris Unique Key 与离线质量执行器保证，
 * 不在单条流式记录上评估。
 * severity：ERROR 按策略阻断（路由脏数据通道或使作业失败），WARN 记录告警。
 */
public class QualityRule {

    /** 规则类型（契约 §11） */
    public enum Type { NOT_NULL, GREATER_THAN, LESS_THAN, RANGE, REGEX, TIMELINESS }

    /** 严重级别 */
    public enum Severity { ERROR, WARN }

    public final String name;
    public final Type type;
    public final String column;
    public final Severity severity;
    /** GREATER_THAN/LESS_THAN 阈值；RANGE 下界；TIMELINESS 容忍分钟数 */
    public final BigDecimal value;
    /** RANGE 上界 */
    public final BigDecimal upper;
    /** REGEX 表达式 */
    public final String pattern;

    public QualityRule(String name, Type type, String column, Severity severity,
                       BigDecimal value, BigDecimal upper, String pattern) {
        this.name = name;
        this.type = type;
        this.column = column;
        this.severity = severity;
        this.value = value;
        this.upper = upper;
        this.pattern = pattern;
    }

    public static QualityRule notNull(String name, String column, Severity severity) {
        return new QualityRule(name, Type.NOT_NULL, column, severity, null, null, null);
    }

    public static QualityRule greaterThan(String name, String column, BigDecimal value, Severity severity) {
        return new QualityRule(name, Type.GREATER_THAN, column, severity, value, null, null);
    }

    public static QualityRule lessThan(String name, String column, BigDecimal value, Severity severity) {
        return new QualityRule(name, Type.LESS_THAN, column, severity, value, null, null);
    }

    public static QualityRule range(String name, String column, BigDecimal min, BigDecimal max, Severity severity) {
        return new QualityRule(name, Type.RANGE, column, severity, min, max, null);
    }

    public static QualityRule regex(String name, String column, String pattern, Severity severity) {
        return new QualityRule(name, Type.REGEX, column, severity, null, null, pattern);
    }

    /** TIMELINESS：时间不得超前当前时间 toleranceMinutes 分钟；update_time 额外要求不早于 create_time */
    public static QualityRule timeliness(String name, String column, long toleranceMinutes, Severity severity) {
        return new QualityRule(name, Type.TIMELINESS, column, severity,
                BigDecimal.valueOf(toleranceMinutes), null, null);
    }

    /**
     * 评估单条记录；返回违规原因，null 表示通过。
     */
    public String evaluate(OrderEvent e) {
        switch (type) {
            case NOT_NULL: {
                String v = stringValue(e, column);
                if (v == null || v.isBlank()) {
                    return column + " 为空";
                }
                return null;
            }
            case GREATER_THAN: {
                BigDecimal v = numericValue(e, column);
                if (v == null || v.compareTo(value) <= 0) {
                    return column + " 必须大于 " + value.toPlainString() + "，实际: " + v;
                }
                return null;
            }
            case LESS_THAN: {
                BigDecimal v = numericValue(e, column);
                if (v == null || v.compareTo(value) >= 0) {
                    return column + " 必须小于 " + value.toPlainString() + "，实际: " + v;
                }
                return null;
            }
            case RANGE: {
                BigDecimal v = numericValue(e, column);
                if (v == null || v.compareTo(value) < 0 || v.compareTo(upper) > 0) {
                    return column + " 必须在 [" + value.toPlainString() + "," + upper.toPlainString()
                            + "] 内，实际: " + v;
                }
                return null;
            }
            case REGEX: {
                String v = stringValue(e, column);
                if (v == null || !v.matches(pattern)) {
                    return column + " 不满足正则 " + pattern + "，实际: " + v;
                }
                return null;
            }
            case TIMELINESS: {
                String raw = stringValue(e, column);
                LocalDateTime t = TimeUtil.parseFlexible(raw);
                if (t == null) {
                    return column + " 无法解析: " + raw;
                }
                LocalDateTime limit = LocalDateTime.now(ZoneOffset.UTC).plusMinutes(value.longValue());
                if (t.isAfter(limit)) {
                    return column + " 超前当前时间（容忍 " + value.longValue() + " 分钟）: " + raw;
                }
                if ("update_time".equals(column)) {
                    LocalDateTime create = TimeUtil.parseFlexible(e.createTime);
                    if (create != null && t.isBefore(create)) {
                        return "update_time 早于 create_time: " + raw + " < " + e.createTime;
                    }
                }
                return null;
            }
            default:
                return null;
        }
    }

    /** 按列名取字符串值 */
    private static String stringValue(OrderEvent e, String column) {
        switch (column) {
            case "order_id": return String.valueOf(e.orderId);
            case "user_id": return e.userId;
            case "product_id": return String.valueOf(e.productId);
            case "amount": return e.amount == null ? null : e.amount.toPlainString();
            case "status": return String.valueOf(e.status);
            case "create_time": return e.createTime;
            case "update_time": return e.updateTime;
            case "etl_time": return e.etlTime;
            case "op": return e.op;
            default: return null;
        }
    }

    /** 按列名取数值 */
    private static BigDecimal numericValue(OrderEvent e, String column) {
        switch (column) {
            case "order_id": return BigDecimal.valueOf(e.orderId);
            case "product_id": return BigDecimal.valueOf(e.productId);
            case "amount": return e.amount;
            case "status": return BigDecimal.valueOf(e.status);
            default: return null;
        }
    }
}
