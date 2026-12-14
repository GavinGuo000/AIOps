package com.idap.batch.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 作业提交/停止结果（与前端 JobActionResult 对齐）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class JobActionResultVO implements Serializable {

    /** 操作后平台状态 */
    private String status;

    /** Spark submissionId */
    private String sparkSubmissionId;

    /** 提示信息 */
    private String message;
}
