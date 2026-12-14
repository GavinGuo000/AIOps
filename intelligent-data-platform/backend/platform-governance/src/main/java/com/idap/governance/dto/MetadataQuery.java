package com.idap.governance.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 元数据分页条件（与前端 MetadataQuery 对齐）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class MetadataQuery extends PageQuery {

    /** 来源类型 */
    private String sourceType;

    /** 库名 */
    private String databaseName;

    /** 表名（模糊） */
    private String tableName;

    /** 字段名（模糊） */
    private String columnName;
}
