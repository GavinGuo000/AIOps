package com.idap.batch.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * Spark 作业视图（与前端 BatchJob 对齐，camelCase）。
 */
@Data
public class SparkJobVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 作业名称 */
    private String name;

    /** 作业类型：JAR/SQL */
    private String jobType;

    /** jar 路径 */
    private String jarPath;

    /** 主类 */
    private String mainClass;

    /** Spark SQL */
    private String sparkSql;

    /** 应用参数 */
    private String appArgs;

    /** Driver 内存 */
    private String driverMemory;

    /** Executor 内存 */
    private String executorMemory;

    /** Executor 核数 */
    private Integer executorCores;

    /** Executor 数量 */
    private Integer numExecutors;

    /** Spark REST 提交 ID */
    private String sparkSubmissionId;

    /** 扩展配置 */
    private String configJson;

    /** 状态 */
    private String status;

    /** 提交时间 */
    private OffsetDateTime submitTime;

    /** 结束时间 */
    private OffsetDateTime endTime;

    /** 最近异常 */
    private String lastError;

    /** 描述 */
    private String description;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
