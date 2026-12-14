package com.idap.ingestion.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.OffsetDateTime;

/**
 * 数据采集任务（de_data_task，契约 §9 ingestion：MySQL→Kafka CDC）。
 * 运行时句柄（Gateway session/operation、Flink JobID）存 config_json.runtime 节点。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_data_task")
public class DeDataTask extends BaseEntity {

    /** 任务名称 */
    private String name;

    /** 源数据源 ID（de_datasource.id） */
    private Long datasourceId;

    /** 任务类型：FULL/INCREMENT/FULL_INCREMENT */
    private String taskType;

    /** 源数据库（如 shop） */
    private String sourceDatabase;

    /** 源数据表（如 orders） */
    private String sourceTable;

    /** 目标 Kafka Topic（如 ods.orders） */
    private String targetTopic;

    /** 关联 Flink 作业记录 ID（de_flink_job.id，CDC 经 Gateway 提交时为空） */
    private Long flinkJobId;

    /** 作业并行度 */
    private Integer parallelism;

    /** Checkpoint 间隔（毫秒） */
    private Long checkpointIntervalMs;

    /** CDC 启动模式：initial/latest-offset/earliest-offset/specific-offset */
    private String startupMode;

    /** 扩展配置 JSON（server-id、运行时句柄等） */
    private String configJson;

    /** 状态：DRAFT/RUNNING/STOPPED/FAILED */
    private String status;

    /** 最近异常信息 */
    private String lastError;

    /** 最近启动时间 */
    private OffsetDateTime startedTime;

    /** 最近停止时间 */
    private OffsetDateTime stoppedTime;
}
