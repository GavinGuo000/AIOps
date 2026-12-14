package com.idap.governance.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 质量规则分页条件（与前端 QualityRuleQuery 对齐）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class QualityRuleQuery extends PageQuery {

    /** 名称（模糊） */
    private String name;

    /** 规则类型 */
    private String ruleType;

    /** 严重级别：ERROR/WARN */
    private String severity;

    /** 表名（模糊） */
    private String tableName;
}
