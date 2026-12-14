package com.idap.streaming.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * Flink 作业视图对象（与前端 StreamingJob 对齐，camelCase）。
 */
@Data
public class FlinkJobVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 作业名称 */
    private String name;

    /** 作业类型：JAR/SQL/CDC */
    private String jobType;

    /** jar 路径 */
    private String jarPath;

    /** 入口类 */
    private String entryClass;

    /** SQL 内容（jobType=SQL 时从 jobConfig.sql 提取） */
    private String sql;

    /** Flink 运行时 JobID */
    private String flinkJobId;

    /** 并行度 */
    private Integer parallelism;

    /** Checkpoint 间隔（毫秒） */
    private Long checkpointIntervalMs;

    /** Savepoint 恢复路径 */
    private String savepointPath;

    /** 作业参数 JSON */
    private String jobConfig;

    /** 状态 */
    private String status;

    /** 最近提交时间 */
    private OffsetDateTime submitTime;

    /** 最近结束时间 */
    private OffsetDateTime endTime;

    /** 最近异常信息 */
    private String lastError;

    /** 描述（从 jobConfig.description 提取） */
    private String description;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
