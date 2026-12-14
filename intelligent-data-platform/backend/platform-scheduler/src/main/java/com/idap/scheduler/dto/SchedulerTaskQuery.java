package com.idap.scheduler.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 调度任务分页条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class SchedulerTaskQuery extends PageQuery {

    /** 名称（模糊） */
    private String name;

    /** 目标类型 */
    private String taskType;

    /** 启用状态 */
    private Integer enabled;
}
