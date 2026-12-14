package com.idap.governance.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 元数据视图（与前端 MetadataRecord 对齐）。
 */
@Data
public class MetadataVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 来源类型 */
    private String sourceType;

    /** 数据源 ID */
    private Long datasourceId;

    /** Catalog ID */
    private Long catalogId;

    /** 库名 */
    private String databaseName;

    /** 表名 */
    private String tableName;

    /** 字段名 */
    private String columnName;

    /** 字段类型 */
    private String columnType;

    /** 字段注释 */
    private String columnComment;

    /** 是否主键 */
    private Integer isPrimaryKey;

    /** 是否可空 */
    private Integer isNullable;

    /** 字段序号 */
    private Integer ordinalPosition;

    /** 扩展 JSON */
    private String extraJson;

    /** 同步时间 */
    private OffsetDateTime syncedTime;

    /** 创建时间 */
    private OffsetDateTime createTime;
}
