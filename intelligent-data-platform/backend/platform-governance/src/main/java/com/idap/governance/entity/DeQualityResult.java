package com.idap.governance.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * 数据质量检查结果（de_quality_result，保留 90 天）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_quality_result")
public class DeQualityResult extends BaseEntity {

    /** 规则 ID（de_quality_rule.id） */
    private Long ruleId;

    /** 规则名称（冗余便于查询） */
    private String ruleName;

    /** 目标表（库.表） */
    private String targetTable;

    /** 检查时间 */
    private OffsetDateTime checkTime;

    /** 检查总行数 */
    private Long totalCount;

    /** 通过行数 */
    private Long passCount;

    /** 失败行数（错误样本数） */
    private Long failCount;

    /** 通过率（百分比） */
    private BigDecimal passRate;

    /** 结果：PASS/FAIL/WARN */
    private String status;

    /** 失败明细/样例 JSON（checkSql、errorSamples、blocking 等） */
    private String detailJson;
}
