package com.idap.ingestion.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 采集任务视图对象。
 */
@Data
public class TaskVO implements Serializable {

    /** 任务 ID */
    private Long id;

    /** 名称 */
    private String name;

    /** 源数据源 ID */
    private Long datasourceId;

    /** 任务类型 */
    private String taskType;

    /** 源数据库 */
    private String sourceDatabase;

    /** 源数据表 */
    private String sourceTable;

    /** 目标 Topic */
    private String targetTopic;

    /** 并行度 */
    private Integer parallelism;

    /** Checkpoint 间隔（毫秒） */
    private Long checkpointIntervalMs;

    /** CDC 启动模式 */
    private String startupMode;

    /** 状态：DRAFT/RUNNING/STOPPED/FAILED */
    private String status;

    /** Flink 运行时 JobID（Gateway 提交后回填） */
    private String flinkJobId;

    /** 最近异常信息 */
    private String lastError;

    /** 最近启动时间 */
    private OffsetDateTime startedTime;

    /** 最近停止时间 */
    private OffsetDateTime stoppedTime;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
