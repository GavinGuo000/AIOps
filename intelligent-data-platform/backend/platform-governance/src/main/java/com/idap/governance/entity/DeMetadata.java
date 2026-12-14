package com.idap.governance.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.OffsetDateTime;

/**
 * 元数据（de_metadata，由 ingestion 元数据任务写入，本模块只读查询）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_metadata")
public class DeMetadata extends BaseEntity {

    /** 来源类型：MYSQL/KAFKA/ICEBERG/DORIS/POSTGRESQL */
    private String sourceType;

    /** 数据源 ID（关系型来源） */
    private Long datasourceId;

    /** Iceberg Catalog ID（ICEBERG 来源） */
    private Long catalogId;

    /** 库名/命名空间 */
    private String databaseName;

    /** 表名/Topic 名 */
    private String tableName;

    /** 字段名（表级记录为空） */
    private String columnName;

    /** 字段类型 */
    private String columnType;

    /** 字段注释 */
    private String columnComment;

    /** 是否主键：1 是，0 否 */
    private Integer isPrimaryKey;

    /** 是否可空：1 是，0 否 */
    private Integer isNullable;

    /** 字段序号 */
    private Integer ordinalPosition;

    /** 扩展信息 JSON */
    private String extraJson;

    /** 最近采集同步时间 */
    private OffsetDateTime syncedTime;
}
