package com.idap.batch.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * Spark 作业创建/更新请求（与前端 BatchJobForm 对齐）。
 */
@Data
public class SparkJobRequest implements Serializable {

    /** 作业名称 */
    @NotBlank(message = "作业名称不能为空")
    @Size(max = 128, message = "名称最长 128 字符")
    private String name;

    /** 作业类型：JAR/SQL */
    private String jobType = "JAR";

    /** jar 路径（共享卷 spark-jobs） */
    @Size(max = 512, message = "jar 路径最长 512 字符")
    private String jarPath;

    /** 主类 */
    @Size(max = 255, message = "主类最长 255 字符")
    private String mainClass;

    /** Spark SQL（jobType=SQL） */
    private String sparkSql;

    /** 应用参数（JSON 数组或空格分隔） */
    private String appArgs;

    /** Driver 内存 */
    private String driverMemory = "1g";

    /** Executor 内存 */
    private String executorMemory = "1g";

    /** Executor 核数 */
    private Integer executorCores = 1;

    /** Executor 数量 */
    private Integer numExecutors = 2;

    /** 扩展配置 JSON */
    private String configJson;

    /** 描述 */
    @Size(max = 255, message = "描述最长 255 字符")
    private String description;
}
