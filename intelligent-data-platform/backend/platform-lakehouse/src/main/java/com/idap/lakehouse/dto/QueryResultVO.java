package com.idap.lakehouse.dto;

import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 查询/预览结果（与前端 QueryResult 对齐）。
 */
@Data
public class QueryResultVO implements Serializable {

    /** 列名列表 */
    private List<String> columns;

    /** 行数据 */
    private List<List<Object>> rows;

    /** 返回行数 */
    private int rowCount;

    /** 耗时（毫秒） */
    private long costMs;
}
