package com.idap.streaming.dto;

import lombok.Data;

import java.io.Serializable;

/**
 * 作业运行时状态（GET /streaming/jobs/{id}/status，与前端 JobStatusInfo 对齐）。
 */
@Data
public class JobStatusVO implements Serializable {

    /** 平台状态（与 Flink 原始状态对齐后落库） */
    private String status;

    /** Flink 原始状态（RUNNING/RESTARTING/...） */
    private String flinkState;

    /** Flink 运行时 JobID */
    private String flinkJobId;

    /** 最近异常信息 */
    private String lastError;

    /** 提示信息 */
    private String message;
}
