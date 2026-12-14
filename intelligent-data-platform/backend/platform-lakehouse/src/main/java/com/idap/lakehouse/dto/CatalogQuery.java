package com.idap.lakehouse.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Iceberg Catalog 分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class CatalogQuery extends PageQuery {

    /** 名称（模糊） */
    private String name;

    /** Catalog 类型：JDBC */
    private String type;
}
