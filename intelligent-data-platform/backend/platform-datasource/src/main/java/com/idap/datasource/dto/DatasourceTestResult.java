package com.idap.datasource.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 数据源连通测试结果。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class DatasourceTestResult implements Serializable {

    /** 是否连通 */
    private boolean connected;

    /** 结果说明（失败原因） */
    private String message;

    /** 耗时（毫秒） */
    private long costMs;
}
