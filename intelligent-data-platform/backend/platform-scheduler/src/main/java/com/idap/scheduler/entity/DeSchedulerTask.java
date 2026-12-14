package com.idap.scheduler.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.OffsetDateTime;

/**
 * 调度任务登记（de_scheduler_task，06_extra.sql）。
 * 实际周期调度由 DolphinScheduler 管理，本表登记映射与最近触发状态。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_scheduler_task")
public class DeSchedulerTask extends BaseEntity {

    /** 任务名称（未删除内唯一） */
    private String name;

    /** 调度目标类型：SPARK/FLINK/INGESTION/QUALITY/DS_PROCESS */
    private String taskType;

    /** 平台内目标作业 ID */
    private Long targetId;

    /** Cron 表达式（登记展示用） */
    private String cronExpression;

    /** DolphinScheduler 项目 Code */
    private Long dsProjectCode;

    /** DolphinScheduler 流程定义 Code */
    private Long dsProcessCode;

    /** 启动参数 JSON（DS startParams） */
    private String paramsJson;

    /** 是否启用：1 启用，0 停用 */
    private Integer enabled;

    /** 描述 */
    private String description;

    /** 最近触发时间 */
    private OffsetDateTime lastTriggerTime;

    /** 最近触发状态：SUCCESS/FAILED */
    private String lastTriggerStatus;

    /** 最近异常信息 */
    private String lastError;
}
