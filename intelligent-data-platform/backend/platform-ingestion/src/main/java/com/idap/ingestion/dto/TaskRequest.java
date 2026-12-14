package com.idap.ingestion.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 采集任务创建/更新请求。
 */
@Data
public class TaskRequest implements Serializable {

    /** 任务名称 */
    @NotBlank(message = "任务名称不能为空")
    @Size(max = 128, message = "名称最长 128 字符")
    private String name;

    /** 源数据源 ID */
    @NotNull(message = "数据源不能为空")
    private Long datasourceId;

    /** 任务类型：FULL/INCREMENT/FULL_INCREMENT */
    private String taskType = "FULL_INCREMENT";

    /** 源数据库 */
    @NotBlank(message = "源数据库不能为空")
    private String sourceDatabase;

    /** 源数据表 */
    @NotBlank(message = "源数据表不能为空")
    private String sourceTable;

    /** 目标 Kafka Topic */
    @NotBlank(message = "目标 Topic 不能为空")
    private String targetTopic;

    /** 并行度 */
    @Min(value = 1, message = "并行度最小为 1")
    private Integer parallelism = 1;

    /** Checkpoint 间隔（毫秒） */
    @Min(value = 1000, message = "Checkpoint 间隔最小 1000ms")
    private Long checkpointIntervalMs = 60000L;

    /** CDC 启动模式 */
    private String startupMode = "initial";

    /** 扩展配置 JSON（如 {"serverId":"5401-5404"}） */
    private String configJson;
}
