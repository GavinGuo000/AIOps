package com.idap.lakehouse.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Iceberg Catalog 登记（de_iceberg_catalog，契约 §9 lakehouse）。
 * JdbcCatalog（PostgreSQL iceberg_catalog 库）+ S3FileIO（MinIO）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_iceberg_catalog")
public class DeIcebergCatalog extends BaseEntity {

    /** Catalog 名称 */
    private String name;

    /** Catalog 类型：JDBC（契约固定方案） */
    private String catalogType;

    /** JdbcCatalog URI（jdbc:postgresql://postgres:5432/iceberg_catalog） */
    private String uri;

    /** 仓库根路径（s3://warehouse/） */
    private String warehouse;

    /** S3 兼容端点（MINIO_ENDPOINT） */
    private String s3Endpoint;

    /** 附加属性 JSON（s3.path-style-access=true、jdbc.user 等；密钥不落库） */
    private String properties;

    /** 描述 */
    private String description;

    /** 状态：1 启用，0 禁用 */
    private Integer status;
}
