package com.idap.lakehouse.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Iceberg 表登记分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TableQuery extends PageQuery {

    /** 所属 Catalog ID */
    private Long catalogId;

    /** 库名 */
    private String database;

    /** 表名（模糊） */
    private String name;

    /** 数仓分层 */
    private String layer;
}
