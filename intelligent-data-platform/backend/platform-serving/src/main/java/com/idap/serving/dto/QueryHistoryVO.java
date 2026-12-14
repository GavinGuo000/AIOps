package com.idap.serving.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 查询历史视图（GET /serving/query-history，与前端 QueryHistory 对齐）。
 */
@Data
public class QueryHistoryVO implements Serializable {

    /** 主键 */
    private Long id;

    /** 执行的 SQL */
    private String sql;

    /** 目标库 */
    private String database;

    /** 执行人 */
    private String username;

    /** SUCCESS/FAILED/REJECTED */
    private String status;

    /** 返回行数 */
    private Integer rowCount;

    /** 耗时（毫秒） */
    private Long costMs;

    /** 失败原因 */
    private String errorMessage;

    /** 查询时间 */
    private OffsetDateTime createTime;
}
