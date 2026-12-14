package com.idap.lakehouse.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * Iceberg 表视图（登记表信息 + 运行时 schema/partitions/snapshots，与前端 IcebergTable 对齐）。
 */
@Data
public class TableVO implements Serializable {

    /** 登记主键（未登记时为 null） */
    private Long id;

    /** 所属 Catalog ID */
    private Long catalogId;

    /** Catalog 名称 */
    private String catalogName;

    /** 库名 */
    private String database;

    /** 表名 */
    private String name;

    /** 表存储路径 */
    private String location;

    /** 字段列表（Iceberg API 实时） */
    private List<ColumnVO> schema;

    /** 分区规格描述（如 days(create_time)） */
    private List<String> partitions;

    /** 快照列表（Iceberg API 实时） */
    private List<SnapshotVO> snapshots;

    /** 当前快照总行数（扫描统计，失败为 null） */
    private Long recordCount;

    /** 数仓分层 */
    private String layer;

    /** 主键字段（逗号分隔） */
    private String primaryKeys;

    /** Iceberg 格式版本 */
    private Integer formatVersion;

    /** 当前快照 ID */
    private Long currentSnapshotId;

    /** 描述 */
    private String description;

    /** 登记状态 */
    private Integer status;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
