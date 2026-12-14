package com.idap.lakehouse.dto;

import lombok.Data;

import java.io.Serializable;
import java.util.Map;

/**
 * Iceberg 快照（与前端 IcebergSnapshot 对齐）。
 */
@Data
public class SnapshotVO implements Serializable {

    /** 快照 ID */
    private Long snapshotId;

    /** 父快照 ID */
    private Long parentId;

    /** 提交时间（毫秒） */
    private Long timestampMs;

    /** 操作类型：append/overwrite/delete/replace */
    private String operation;

    /** 摘要（added-data-files / total-records 等） */
    private Map<String, String> summary;
}
