package com.idap.serving.dto;

import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 查询结果（列 + 行，与前端 QueryResult 对齐）。
 */
@Data
public class QueryResultVO implements Serializable {

    /** 列名列表 */
    private List<String> columns;

    /** 行数据（每行为列值数组） */
    private List<List<Object>> rows;

    /** 返回行数 */
    private int rowCount;

    /** 执行耗时（毫秒） */
    private long costMs;
}
