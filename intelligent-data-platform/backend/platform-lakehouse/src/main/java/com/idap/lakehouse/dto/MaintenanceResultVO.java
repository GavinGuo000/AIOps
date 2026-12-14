package com.idap.lakehouse.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 表维护提交结果（与前端 MaintenanceResult 对齐）。
 * 维护经 Spark 作业异步执行，detail 为 Spark submissionId。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class MaintenanceResultVO implements Serializable {

    /** 是否提交成功 */
    private Boolean success;

    /** 维护动作 */
    private String action;

    /** 提示信息 */
    private String message;

    /** Spark submissionId（可经 /batch 或 Spark UI 跟踪） */
    private String detail;
}
