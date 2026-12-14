package com.idap.governance.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 质量规则创建/更新请求（与前端 QualityRuleForm 对齐）。
 */
@Data
public class QualityRuleRequest implements Serializable {

    /** 规则名称 */
    @NotBlank(message = "规则名称不能为空")
    @Size(max = 128, message = "名称最长 128 字符")
    private String name;

    /** 规则类型 */
    @NotBlank(message = "规则类型不能为空")
    @Pattern(regexp = "NOT_NULL|UNIQUE|GREATER_THAN|LESS_THAN|RANGE|REGEX|TIMELINESS",
            message = "规则类型仅支持 NOT_NULL/UNIQUE/GREATER_THAN/LESS_THAN/RANGE/REGEX/TIMELINESS")
    private String ruleType;

    /** 严重级别：ERROR（阻断）/WARN（告警） */
    @Pattern(regexp = "ERROR|WARN", message = "severity 仅支持 ERROR/WARN")
    private String severity = "WARN";

    /** 目标类型：DORIS/ICEBERG（KAFKA/MYSQL 暂未支持） */
    @NotBlank(message = "目标类型不能为空")
    private String targetType = "DORIS";

    /** Iceberg Catalog ID */
    private Long catalogId;

    /** 数据源 ID */
    private Long datasourceId;

    /** 目标库名 */
    private String databaseName;

    /** 目标表名 */
    @NotBlank(message = "目标表不能为空")
    private String tableName;

    /** 目标字段 */
    private String columnName;

    /** 规则参数（阈值/区间 min,max/正则/时效分钟数） */
    @Size(max = 512, message = "规则参数最长 512 字符")
    private String ruleExpression;

    /** 是否启用：1 启用，0 停用 */
    private Integer enabled = 1;

    /** 描述 */
    @Size(max = 255, message = "描述最长 255 字符")
    private String description;
}
