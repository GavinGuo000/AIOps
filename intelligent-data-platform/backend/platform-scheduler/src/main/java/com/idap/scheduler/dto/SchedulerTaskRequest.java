package com.idap.scheduler.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 调度任务创建/更新请求（与前端 SchedulerTaskForm 对齐，cron 字段名兼容）。
 */
@Data
public class SchedulerTaskRequest implements Serializable {

    /** 任务名称 */
    @NotBlank(message = "任务名称不能为空")
    @Size(max = 128, message = "名称最长 128 字符")
    private String name;

    /** 目标类型：SPARK/FLINK/INGESTION/QUALITY/DS_PROCESS */
    private String taskType = "SPARK";

    /** 平台内目标作业 ID */
    private Long targetId;

    /** Cron 表达式（登记展示） */
    @Size(max = 128, message = "cron 最长 128 字符")
    private String cron;

    /** DS 项目 Code */
    private Long dsProjectCode;

    /** DS 流程定义 Code */
    private Long dsProcessCode;

    /** 启动参数 JSON */
    private String params;

    /** 是否启用 */
    private Integer enabled = 1;

    /** 描述 */
    @Size(max = 255, message = "描述最长 255 字符")
    private String description;
}
