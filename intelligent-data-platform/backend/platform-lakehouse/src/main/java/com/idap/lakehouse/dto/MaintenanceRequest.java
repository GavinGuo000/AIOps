package com.idap.lakehouse.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

import java.io.Serializable;

/**
 * Iceberg 表维护请求（POST /lakehouse/tables/{id}/maintenance）。
 * 经 Spark REST 提交 com.idap.spark.SparkSqlRunnerJob 执行维护模板。
 */
@Data
public class MaintenanceRequest implements Serializable {

    /** 动作：COMPACT（小文件合并）/EXPIRE_SNAPSHOTS（快照过期）/REMOVE_ORPHAN_FILES（孤儿清理） */
    @NotBlank(message = "action 不能为空")
    @Pattern(regexp = "COMPACT|EXPIRE_SNAPSHOTS|REMOVE_ORPHAN_FILES",
            message = "action 仅支持 COMPACT/EXPIRE_SNAPSHOTS/REMOVE_ORPHAN_FILES")
    private String action;

    /** 保留最近 N 个快照（EXPIRE_SNAPSHOTS，默认 5） */
    private Integer retainLast;

    /** 过期阈值（毫秒时间戳，早于该时间的快照/文件才清理；缺省按动作默认保留期） */
    private Long olderThanMs;

    /** 目标文件字节数（COMPACT，默认 128MB） */
    private Long targetFileSizeBytes;
}
