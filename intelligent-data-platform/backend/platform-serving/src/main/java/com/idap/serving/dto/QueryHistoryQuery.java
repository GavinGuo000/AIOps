package com.idap.serving.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 查询历史分页条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class QueryHistoryQuery extends PageQuery {

    /** 目标库 */
    private String database;

    /** 执行人 */
    private String username;

    /** 状态：SUCCESS/FAILED/REJECTED */
    private String status;
}
