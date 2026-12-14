package com.idap.batch.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.OffsetDateTime;

/**
 * Spark 离线计算作业（de_spark_job，契约 §9 batch）。
 * 提交经 Spark Standalone REST http://spark-master:6066/v1/submissions/*。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_spark_job")
public class DeSparkJob extends BaseEntity {

    /** 作业名称 */
    private String name;

    /** 作业类型：JAR/SQL */
    private String jobType;

    /** 作业 jar 路径（共享卷 spark-jobs） */
    private String jarPath;

    /** 主类全限定名 */
    private String mainClass;

    /** Spark SQL 文本（SQL 类型作业，提交时写入共享卷并交给 SparkSqlRunnerJob） */
    private String sparkSql;

    /** 应用参数（JSON 数组或空格分隔） */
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

    /** 扩展配置 JSON */
    private String configJson;

    /** 状态：CREATED/SUBMITTED/RUNNING/STOPPED/FAILED/FINISHED */
    private String status;

    /** 最近提交时间 */
    private OffsetDateTime submitTime;

    /** 最近结束时间 */
    private OffsetDateTime endTime;

    /** 最近异常信息 */
    private String lastError;
}
