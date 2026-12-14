package com.idap.streaming;

import com.idap.streaming.model.OrderEvent;
import com.idap.streaming.quality.QualityRule;
import com.idap.streaming.quality.QualityRules;
import com.idap.streaming.util.TimeUtil;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 质量规则测试：空值/主键/金额/时间/正则/范围。
 */
class QualityRulesTest {

    private static OrderEvent validEvent() {
        OrderEvent e = new OrderEvent();
        e.orderId = 1001;
        e.userId = "U001";
        e.productId = 2001;
        e.amount = new BigDecimal("200.00");
        e.status = 1;
        e.createTime = TimeUtil.now();
        e.updateTime = TimeUtil.now();
        e.etlTime = TimeUtil.now();
        e.op = "c";
        return e;
    }

    private static QualityRule rule(String name) {
        List<QualityRule> rules = QualityRules.defaultRules();
        return rules.stream().filter(r -> r.name.equals(name)).findFirst().orElseThrow();
    }

    @Test
    void 合法记录通过全部默认规则() {
        OrderEvent e = validEvent();
        for (QualityRule r : QualityRules.defaultRules()) {
            assertNull(r.evaluate(e), "规则 " + r.name + " 应通过");
        }
    }

    @Test
    void 空值检查() {
        OrderEvent e = validEvent();
        e.userId = null;
        assertNotNull(rule("user_id_not_null").evaluate(e));
    }

    @Test
    void 主键必须为正() {
        OrderEvent e = validEvent();
        e.orderId = 0;
        assertNotNull(rule("order_id_positive").evaluate(e));
    }

    @Test
    void 金额必须大于零() {
        OrderEvent e = validEvent();
        e.amount = BigDecimal.ZERO;
        String violation = rule("amount_positive").evaluate(e);
        assertNotNull(violation);
        assertTrue(violation.contains("amount"));
    }

    @Test
    void 金额上限告警() {
        OrderEvent e = validEvent();
        e.amount = new BigDecimal("100000000.00");
        assertNotNull(rule("amount_less_than_max").evaluate(e));
    }

    @Test
    void 状态范围检查() {
        OrderEvent e = validEvent();
        e.status = 9;
        assertNotNull(rule("status_range").evaluate(e));
        e.status = 5;
        assertNull(rule("status_range").evaluate(e));
    }

    @Test
    void 用户ID正则检查() {
        OrderEvent e = validEvent();
        e.userId = "invalid-user";
        assertNotNull(rule("user_id_regex").evaluate(e));
    }

    @Test
    void 时间不得超前() {
        OrderEvent e = validEvent();
        e.createTime = "2099-01-01T00:00:00";
        assertNotNull(rule("create_time_not_future").evaluate(e));
    }

    @Test
    void 更新时间不得早于创建时间() {
        OrderEvent e = validEvent();
        e.createTime = "2026-12-14T10:00:00";
        e.updateTime = "2026-12-14T09:00:00";
        assertNotNull(rule("update_time_order").evaluate(e));
    }
}
