package com.idap.streaming.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * Flink 作业创建/更新请求。
 * JAR 类型须给 jarPath+entryClass；SQL 类型内容存 jobConfig.sql（经 Gateway 执行，本模块仅登记）。
 */
@Data
public class FlinkJobRequest implements Serializable {

    /** 作业名称 */
    @NotBlank(message = "作业名称不能为空")
    @Size(max = 128, message = "名称最长 128 字符")
    private String name;

    /** 作业类型：JAR/SQL/CDC */
    private String jobType = "JAR";

    /** 作业 jar 路径（共享卷 flink-jobs） */
    @Size(max = 512, message = "jar 路径最长 512 字符")
    private String jarPath;

    /** 入口类全限定名 */
    @Size(max = 255, message = "入口类最长 255 字符")
    private String entryClass;

    /** SQL 作业内容（jobType=SQL 时写入 jobConfig 的 sql 键） */
    private String sql;

    /** 并行度 */
    @Min(value = 1, message = "并行度最小为 1")
    private Integer parallelism = 1;

    /** Checkpoint 间隔（毫秒） */
    @Min(value = 1000, message = "Checkpoint 间隔最小 1000ms")
    private Long checkpointIntervalMs = 60000L;

    /** Savepoint/Checkpoint 恢复路径 */
    @Size(max = 512, message = "savepoint 路径最长 512 字符")
    private String savepointPath;

    /** 作业参数 JSON（提交时展开为 --key value 程序参数） */
    private String jobConfig;

    /** 描述（写入 jobConfig.description，表无独立列） */
    @Size(max = 255, message = "描述最长 255 字符")
    private String description;
}
