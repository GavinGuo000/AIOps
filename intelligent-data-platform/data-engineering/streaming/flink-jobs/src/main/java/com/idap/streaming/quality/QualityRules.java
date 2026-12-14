package com.idap.streaming.quality;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;

/**
 * 默认流式质量规则集（与 governance/quality/rules.yaml 保持一致，
 * 含规范 12.3 示例 order_id_not_null / amount_positive）。
 */
public final class QualityRules {

    private QualityRules() {
    }

    public static List<QualityRule> defaultRules() {
        return Arrays.asList(
                // 空值检查（ERROR）
                QualityRule.notNull("order_id_not_null", "order_id", QualityRule.Severity.ERROR),
                QualityRule.notNull("user_id_not_null", "user_id", QualityRule.Severity.ERROR),
                QualityRule.notNull("product_id_not_null", "product_id", QualityRule.Severity.ERROR),
                QualityRule.notNull("amount_not_null", "amount", QualityRule.Severity.ERROR),
                QualityRule.notNull("create_time_not_null", "create_time", QualityRule.Severity.ERROR),
                // 主键检查（ERROR）
                QualityRule.greaterThan("order_id_positive", "order_id", BigDecimal.ZERO, QualityRule.Severity.ERROR),
                // 金额合法性（ERROR：>0；WARN：上限）
                QualityRule.greaterThan("amount_positive", "amount", BigDecimal.ZERO, QualityRule.Severity.ERROR),
                QualityRule.lessThan("amount_less_than_max", "amount", new BigDecimal("100000000"), QualityRule.Severity.WARN),
                // 状态取值范围（ERROR）
                QualityRule.range("status_range", "status", BigDecimal.ZERO, BigDecimal.valueOf(5), QualityRule.Severity.ERROR),
                // 用户ID格式（WARN）
                QualityRule.regex("user_id_regex", "user_id", "^U[0-9]{3,6}$", QualityRule.Severity.WARN),
                // 时间字段检查（WARN：不得超前当前时间 5 分钟；update_time 不早于 create_time）
                QualityRule.timeliness("create_time_not_future", "create_time", 5, QualityRule.Severity.WARN),
                QualityRule.timeliness("update_time_order", "update_time", 5, QualityRule.Severity.WARN)
        );
    }
}
