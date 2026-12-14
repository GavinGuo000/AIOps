package com.idap.scheduler.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 调度任务视图（与前端 SchedulerTask 对齐，含登记明细）。
 */
@Data
public class SchedulerTaskVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 名称 */
    private String name;

    /** Cron（前端 cron 键） */
    private String cron;

    /** 目标类型（前端 jobType 别名） */
    private String jobType;

    /** 目标类型 */
    private String taskType;

    /** 平台内目标作业 ID */
    private Long targetId;

    /** 目标描述（前端 target，taskType+targetId 组合展示） */
    private String target;

    /** 最近触发状态 */
    private String status;

    /** 最近触发时间 */
    private OffsetDateTime lastTriggerTime;

    /** 描述 */
    private String description;

    /** DS 项目 Code */
    private Long dsProjectCode;

    /** DS 流程定义 Code */
    private Long dsProcessCode;

    /** 启动参数 JSON */
    private String paramsJson;

    /** 是否启用 */
    private Integer enabled;

    /** 最近触发状态原始值 */
    private String lastTriggerStatus;

    /** 最近异常 */
    private String lastError;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
