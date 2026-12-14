package com.idap.serving.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.io.Serializable;
import java.util.Map;

/**
 * Stream Load 写入请求（POST /serving/stream-load，FE 8030 HTTP PUT）。
 */
@Data
public class StreamLoadRequest implements Serializable {

    /** 目标库（如 ads） */
    @NotBlank(message = "database 不能为空")
    private String database;

    /** 目标表 */
    @NotBlank(message = "table 不能为空")
    private String table;

    /** 数据格式：json/csv（默认 json） */
    private String format = "json";

    /** 数据内容（JSON 数组/对象 或 CSV 文本） */
    @NotBlank(message = "data 不能为空")
    private String data;

    /** 导入标签（幂等去重，缺省自动生成） */
    private String label;

    /** 列映射（csv 可选，如 "order_id,user_id,amount"） */
    private String columns;

    /** CSV 列分隔符（默认逗号） */
    private String columnSeparator;

    /** 附加 Stream Load 属性（strict_mode/max_filter_ratio 等） */
    private Map<String, String> properties;
}
