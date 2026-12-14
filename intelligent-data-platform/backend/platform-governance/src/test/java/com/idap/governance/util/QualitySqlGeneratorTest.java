package com.idap.governance.util;

import com.idap.common.exception.BizException;
import com.idap.governance.entity.DeQualityRule;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 质量规则 SQL 生成单元测试（契约 §9 各类型模板）。
 */
class QualitySqlGeneratorTest {

    private DeQualityRule rule(String type, String db, String table, String column, String expression) {
        DeQualityRule rule = new DeQualityRule();
        rule.setRuleType(type);
        rule.setDatabaseName(db);
        rule.setTableName(table);
        rule.setColumnName(column);
        rule.setRuleExpression(expression);
        return rule;
    }

    @Test
    void notNullTemplate() {
        assertEquals("SELECT COUNT(*) AS total_count, COUNT(`order_id`) AS pass_count "
                        + "FROM `dwd`.`order_detail`",
                QualitySqlGenerator.generate(rule("NOT_NULL", "dwd", "order_detail", "order_id", null)));
    }

    @Test
    void uniqueTemplate() {
        assertEquals("SELECT COUNT(*) AS total_count, COUNT(DISTINCT `order_id`) AS pass_count "
                        + "FROM `dwd`.`order_detail`",
                QualitySqlGenerator.generate(rule("UNIQUE", "dwd", "order_detail", "order_id", null)));
    }

    @Test
    void greaterThanTemplate() {
        assertEquals("SELECT COUNT(*) AS total_count, "
                        + "SUM(CASE WHEN `amount` > 0 THEN 1 ELSE 0 END) AS pass_count "
                        + "FROM `dwd`.`order_detail`",
                QualitySqlGenerator.generate(rule("GREATER_THAN", "dwd", "order_detail", "amount", "0")));
    }

    @Test
    void lessThanTemplate() {
        assertTrue(QualitySqlGenerator
                .generate(rule("LESS_THAN", "dwd", "t", "amount", "1000"))
                .contains("`amount` < 1000"));
    }

    @Test
    void rangeTemplate() {
        assertTrue(QualitySqlGenerator
                .generate(rule("RANGE", "dwd", "t", "score", "0,100"))
                .contains("`score` BETWEEN 0 AND 100"));
    }

    @Test
    void regexTemplateEscapesQuotes() {
        String sql = QualitySqlGenerator.generate(
                rule("REGEX", "dwd", "t", "phone", "^1[3-9]\\d{9}$"));
        assertTrue(sql.contains("`phone` REGEXP '^1[3-9]\\d{9}$'"));
    }

    @Test
    void timelinessTemplate() {
        assertTrue(QualitySqlGenerator
                .generate(rule("TIMELINESS", "dwd", "t", "create_time", "120"))
                .contains("`create_time` >= NOW() - INTERVAL 120 MINUTE"));
    }

    @Test
    void invalidIdentifierShouldBeRejected() {
        assertThrows(BizException.class,
                () -> QualitySqlGenerator.generate(rule("NOT_NULL", "dwd; DROP", "t", "c", null)));
        assertThrows(BizException.class,
                () -> QualitySqlGenerator.generate(rule("NOT_NULL", "dwd", "t", "c`x", null)));
    }

    @Test
    void invalidExpressionShouldBeRejected() {
        assertThrows(BizException.class,
                () -> QualitySqlGenerator.generate(rule("GREATER_THAN", "dwd", "t", "amount", "abc")));
        assertThrows(BizException.class,
                () -> QualitySqlGenerator.generate(rule("RANGE", "dwd", "t", "score", "1")));
    }
}
