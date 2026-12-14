package com.idap.datasource.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 数据源分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasourceQuery extends PageQuery {

    /** 名称（模糊） */
    private String name;

    /** 类型：MYSQL/POSTGRESQL/DORIS */
    private String type;

    /** 状态：1 启用，0 禁用 */
    private Integer status;
}
