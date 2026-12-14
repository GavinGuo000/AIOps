package com.idap.governance.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 数据质量规则（de_quality_rule，契约 §9 governance）。
 * severity=ERROR 阻断下游（等价阻断标记），WARN 记录告警。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_quality_rule")
public class DeQualityRule extends BaseEntity {

    /** 规则名称 */
    private String name;

    /** 规则类型：NOT_NULL/UNIQUE/GREATER_THAN/LESS_THAN/RANGE/REGEX/TIMELINESS */
    private String ruleType;

    /** 严重级别：ERROR（阻断）/WARN（告警） */
    private String severity;

    /** 目标类型：DORIS/ICEBERG/KAFKA/MYSQL */
    private String targetType;

    /** Iceberg Catalog ID（target_type=ICEBERG 时） */
    private Long catalogId;

    /** 数据源 ID（target_type=MYSQL/DORIS 时） */
    private Long datasourceId;

    /** 目标库名 */
    private String databaseName;

    /** 目标表名（Kafka 时为 topic） */
    private String tableName;

    /** 目标字段（UNIQUE 可空表示整行） */
    private String columnName;

    /** 规则参数（阈值/区间 min,max/正则/时效分钟数） */
    private String ruleExpression;

    /** 是否启用：1 启用，0 停用 */
    private Integer enabled;

    /** 描述 */
    private String description;
}
