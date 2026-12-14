package com.idap.ingestion.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 采集任务运行状态（GET /ingestion/tasks/{id}/status）。
 * status 为平台状态（DRAFT/RUNNING/STOPPED/FAILED），flinkState 为 Flink 运行时原始状态。
 */
@Data
public class TaskStatusVO implements Serializable {

    /** 任务 ID */
    private Long taskId;

    /** 任务名称 */
    private String name;

    /** 平台状态：DRAFT/RUNNING/STOPPED/FAILED */
    private String status;

    /** Flink 运行时 JobID */
    private String flinkJobId;

    /** Flink 原始状态（RUNNING/FINISHED/CANCELED/FAILED 等；未提交为空） */
    private String flinkState;

    /** 最近启动时间 */
    private OffsetDateTime startedTime;

    /** 最近停止时间 */
    private OffsetDateTime stoppedTime;

    /** 最近异常信息 */
    private String lastError;
}
