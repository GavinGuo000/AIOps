package com.idap.streaming.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Flink 作业分页查询条件（name 模糊 / status / jobType 精确）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class FlinkJobQuery extends PageQuery {

    /** 作业名称（模糊） */
    private String name;

    /** 状态：CREATED/SUBMITTED/RUNNING/STOPPED/FAILED/FINISHED */
    private String status;

    /** 作业类型：JAR/SQL/CDC */
    private String jobType;
}
