package com.idap.batch.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Spark 作业分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class SparkJobQuery extends PageQuery {

    /** 名称（模糊） */
    private String name;

    /** 状态 */
    private String status;

    /** 作业类型：JAR/SQL */
    private String jobType;
}
