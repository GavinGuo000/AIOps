package com.idap.lakehouse.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;
import java.util.Map;

/**
 * Iceberg Catalog 视图（与前端 IcebergCatalog 对齐）。
 */
@Data
public class CatalogVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 名称 */
    private String name;

    /** 类型：JDBC */
    private String type;

    /** JdbcCatalog URI */
    private String uri;

    /** 仓库根路径 */
    private String warehouse;

    /** S3 端点 */
    private String s3Endpoint;

    /** 附加属性 */
    private Map<String, String> properties;

    /** 描述 */
    private String description;

    /** 状态 */
    private Integer status;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
