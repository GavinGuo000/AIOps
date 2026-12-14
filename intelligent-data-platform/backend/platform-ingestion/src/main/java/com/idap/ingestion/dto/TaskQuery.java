package com.idap.ingestion.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 采集任务分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TaskQuery extends PageQuery {

    /** 名称（模糊） */
    private String name;

    /** 状态：DRAFT/RUNNING/STOPPED/FAILED */
    private String status;

    /** 源数据源 ID */
    private Long datasourceId;
}
