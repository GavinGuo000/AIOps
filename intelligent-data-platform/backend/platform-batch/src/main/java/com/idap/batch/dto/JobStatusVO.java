package com.idap.batch.dto;

import lombok.Data;

import java.io.Serializable;

/**
 * 作业运行时状态（与前端 JobStatusInfo 对齐）。
 */
@Data
public class JobStatusVO implements Serializable {

    /** 平台状态 */
    private String status;

    /** Spark driverState（SUBMITTED/RUNNING/FINISHED/FAILED/KILLED/ERROR） */
    private String driverState;

    /** Spark submissionId */
    private String sparkSubmissionId;

    /** Driver Web UI 地址 */
    private String webUi;

    /** Worker 主机 */
    private String workerHost;

    /** 最近异常 */
    private String lastError;

    /** 提示信息 */
    private String message;
}
