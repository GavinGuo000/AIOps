package com.idap.lakehouse.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Iceberg 表登记（de_iceberg_table）。
 * schema/快照/分区运行时以 Iceberg API 为准，本表存登记信息与最近同步快照。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_iceberg_table")
public class DeIcebergTable extends BaseEntity {

    /** 所属 Catalog ID（de_iceberg_catalog.id） */
    private Long catalogId;

    /** 命名空间/库名（ods/dwd/dim/dws/ads） */
    private String databaseName;

    /** 表名 */
    private String tableName;

    /** 数仓分层：ODS/DWD/DIM/DWS/ADS */
    private String layer;

    /** 表存储路径（s3://warehouse/...） */
    private String location;

    /** 最近同步的 Schema JSON */
    private String schemaJson;

    /** 分区规格描述（如 days(create_time)） */
    private String partitionSpec;

    /** 主键字段（逗号分隔，DWD equality delete upsert 用） */
    private String primaryKeys;

    /** Iceberg 格式版本：1/2 */
    private Integer formatVersion;

    /** 最近同步的快照 ID */
    private Long currentSnapshotId;

    /** 描述 */
    private String description;

    /** 状态：1 正常，0 停用 */
    private Integer status;
}
