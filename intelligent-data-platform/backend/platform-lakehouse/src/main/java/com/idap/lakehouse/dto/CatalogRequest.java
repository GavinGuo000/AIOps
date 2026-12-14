package com.idap.lakehouse.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;
import java.util.Map;

/**
 * Iceberg Catalog 创建/更新请求。
 */
@Data
public class CatalogRequest implements Serializable {

    /** Catalog 名称 */
    @NotBlank(message = "Catalog 名称不能为空")
    @Size(max = 128, message = "名称最长 128 字符")
    private String name;

    /** 类型：JDBC（契约固定，忽略传入其他值） */
    private String type = "JDBC";

    /** jdbc:postgresql://postgres:5432/iceberg_catalog */
    @NotBlank(message = "uri 不能为空")
    private String uri;

    /** s3://warehouse/ */
    @NotBlank(message = "warehouse 不能为空")
    private String warehouse;

    /** S3 端点（缺省取 MINIO_ENDPOINT） */
    private String s3Endpoint;

    /** 附加属性（s3.path-style-access=true、jdbc.user 等；密钥不落库） */
    private Map<String, String> properties;

    /** 描述 */
    @Size(max = 255, message = "描述最长 255 字符")
    private String description;

    /** 状态：1 启用，0 禁用 */
    private Integer status = 1;
}
