package com.idap.streaming.util;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 销售聚合纯函数（便于单元测试，不依赖 Flink 运行时）。
 */
public final class SalesMath {

    private SalesMath() {
    }

    /** 金额统一保留 2 位小数（HALF_UP） */
    public static BigDecimal scale2(BigDecimal value) {
        return value == null ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : value.setScale(2, RoundingMode.HALF_UP);
    }

    /** 平均金额 = 总额 / 订单数（2 位小数；订单数为 0 时返回 0.00） */
    public static BigDecimal avg(BigDecimal total, long count) {
        if (count <= 0 || total == null) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return total.divide(BigDecimal.valueOf(count), 2, RoundingMode.HALF_UP);
    }
}
