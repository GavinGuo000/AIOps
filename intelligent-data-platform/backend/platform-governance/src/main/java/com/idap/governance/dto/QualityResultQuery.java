package com.idap.governance.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 质量结果分页条件（与前端 QualityResultQuery 对齐）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class QualityResultQuery extends PageQuery {

    /** 规则 ID */
    private Long ruleId;

    /** 规则名称（模糊） */
    private String ruleName;

    /** 状态：PASS/FAIL/WARN */
    private String status;

    /** 目标表（模糊） */
    private String tableName;
}
