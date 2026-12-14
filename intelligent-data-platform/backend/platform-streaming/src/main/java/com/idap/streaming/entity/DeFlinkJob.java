package com.idap.streaming.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.OffsetDateTime;

/**
 * Flink 实时计算作业（de_flink_job，契约 §9 streaming）。
 * 提交经 Flink REST http://flink-jobmanager:8081（/jars/upload → /jars/{id}/run）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_flink_job")
public class DeFlinkJob extends BaseEntity {

    /** 作业名称 */
    private String name;

    /** 作业类型：JAR/SQL/CDC */
    private String jobType;

    /** 作业 jar 路径（共享卷 flink-jobs，如 /opt/flink-jobs/idap-flink-jobs-1.0.0.jar） */
    private String jarPath;

    /** 入口类全限定名（如 com.idap.streaming.job.OdsToDwdJob） */
    private String entryClass;

    /** Flink 运行时 JobID（提交后回填） */
    private String flinkJobId;

    /** 并行度 */
    private Integer parallelism;

    /** Checkpoint 间隔（毫秒） */
    private Long checkpointIntervalMs;

    /** Savepoint/Checkpoint 恢复路径 */
    private String savepointPath;

    /** 作业参数 JSON（提交时展开为 --key value 程序参数） */
    private String jobConfig;

    /** 状态：CREATED/SUBMITTED/RUNNING/STOPPED/FAILED/FINISHED */
    private String status;

    /** 最近提交时间 */
    private OffsetDateTime submitTime;

    /** 最近结束时间 */
    private OffsetDateTime endTime;

    /** 最近异常信息（/jobs/{id}/exceptions） */
    private String lastError;
}
