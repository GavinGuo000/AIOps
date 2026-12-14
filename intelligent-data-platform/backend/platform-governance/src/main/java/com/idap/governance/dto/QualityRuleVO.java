package com.idap.governance.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 质量规则视图（与前端 QualityRule 对齐；expression/database 为别名键，
 * status/lastRunAt/lastResult 来自最近一次 de_quality_result）。
 */
@Data
public class QualityRuleVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 名称 */
    private String name;

    /** 规则类型 */
    private String ruleType;

    /** 严重级别 */
    private String severity;

    /** 目标类型 */
    private String targetType;

    /** Iceberg Catalog ID */
    private Long catalogId;

    /** 数据源 ID */
    private Long datasourceId;

    /** 目标库名 */
    private String databaseName;

    /** 目标库名别名（前端 database） */
    private String database;

    /** 目标表名 */
    private String tableName;

    /** 目标字段 */
    private String columnName;

    /** 规则参数 */
    private String ruleExpression;

    /** 规则参数别名（前端 expression） */
    private String expression;

    /** 是否启用 */
    private Integer enabled;

    /** 描述 */
    private String description;

    /** 最近一次检查结果（PASS/FAIL/WARN，未执行为 null） */
    private String status;

    /** 最近一次检查时间 */
    private OffsetDateTime lastRunAt;

    /** 最近一次检查通过率（%） */
    private java.math.BigDecimal lastPassRate;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
