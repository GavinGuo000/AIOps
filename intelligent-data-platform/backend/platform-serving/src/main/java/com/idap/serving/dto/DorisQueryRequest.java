package com.idap.serving.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.io.Serializable;

/**
 * Doris 查询请求（POST /serving/query，与前端 DorisQueryRequest 对齐）。
 */
@Data
public class DorisQueryRequest implements Serializable {

    /** 只读 SQL（SELECT/SHOW/DESC） */
    @NotBlank(message = "SQL 不能为空")
    private String sql;

    /** 目标库（默认 ads） */
    private String database;

    /** 返回行数上限（服务端强制 ≤ 全局上限） */
    @Min(value = 1, message = "limit 最小为 1")
    private Integer limit;

    /** 查询超时（秒，服务端强制 ≤ 全局上限） */
    @Min(value = 1, message = "timeoutSeconds 最小为 1")
    private Integer timeoutSeconds;
}
