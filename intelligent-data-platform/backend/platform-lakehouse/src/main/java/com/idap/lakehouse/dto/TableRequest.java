package com.idap.lakehouse.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * Iceberg 表登记创建/更新请求。
 */
@Data
public class TableRequest implements Serializable {

    /** 所属 Catalog ID */
    @NotNull(message = "catalogId 不能为空")
    private Long catalogId;

    /** 库名/命名空间 */
    @NotBlank(message = "库名不能为空")
    private String database;

    /** 表名 */
    @NotBlank(message = "表名不能为空")
    @Size(max = 128, message = "表名最长 128 字符")
    private String name;

    /** 数仓分层：ODS/DWD/DIM/DWS/ADS */
    private String layer;

    /** 主键字段（逗号分隔） */
    @Size(max = 255, message = "主键字段最长 255 字符")
    private String primaryKeys;

    /** 描述 */
    @Size(max = 255, message = "描述最长 255 字符")
    private String description;

    /** 状态：1 正常，0 停用 */
    private Integer status = 1;
}
