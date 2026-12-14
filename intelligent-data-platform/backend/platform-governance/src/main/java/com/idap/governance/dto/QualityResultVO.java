package com.idap.governance.dto;

import lombok.Data;

import java.io.Serializable;
import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * 质量结果视图（与前端 QualityResult 对齐，含 passed/detail/executeTime 别名键）。
 */
@Data
public class QualityResultVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 规则 ID */
    private Long ruleId;

    /** 规则名称 */
    private String ruleName;

    /** 目标表（库.表） */
    private String targetTable;

    /** 目标表别名（前端 tableName） */
    private String tableName;

    /** 是否通过（fail_count=0） */
    private Boolean passed;

    /** 检查总数 */
    private Long totalCount;

    /** 通过数 */
    private Long passCount;

    /** 失败数（错误样本数） */
    private Long failCount;

    /** 失败数别名（前端 failedCount） */
    private Long failedCount;

    /** 通过率（%） */
    private BigDecimal passRate;

    /** PASS/FAIL/WARN */
    private String status;

    /** 详情 JSON */
    private String detailJson;

    /** 详情别名（前端 detail） */
    private String detail;

    /** 检查时间 */
    private OffsetDateTime checkTime;

    /** 检查时间别名（前端 executeTime） */
    private OffsetDateTime executeTime;

    /** 创建时间 */
    private OffsetDateTime createTime;
}
