package com.idap.lakehouse.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.io.Serializable;

/**
 * 湖仓 SQL 查询请求（POST /lakehouse/query，仅允许单表投影 SELECT）。
 */
@Data
public class LakehouseQueryRequest implements Serializable {

    /** Catalog ID（缺省取第一个启用的 Catalog） */
    private Long catalogId;

    /** SELECT 语句（仅支持 SELECT cols FROM ns.table [LIMIT n]） */
    @NotBlank(message = "sql 不能为空")
    private String sql;

    /** 返回行数上限 */
    @Min(value = 1, message = "limit 最小为 1")
    private Integer limit;
}
