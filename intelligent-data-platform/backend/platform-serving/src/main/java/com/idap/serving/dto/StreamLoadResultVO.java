package com.idap.serving.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;

/**
 * Stream Load 结果（对齐 Doris FE/BE 返回 JSON 字段，输出 camelCase）。
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class StreamLoadResultVO implements Serializable {

    /** Success / Fail / Label Already Exists */
    @JsonProperty("Status")
    private String status;

    /** 详情消息 */
    @JsonProperty("Message")
    private String message;

    /** 导入标签 */
    @JsonProperty("Label")
    private String label;

    /** 事务 ID */
    @JsonProperty("TxnId")
    private Long txnId;

    /** 总行数 */
    @JsonProperty("NumberTotalRows")
    private Long numberTotalRows;

    /** 成功行数 */
    @JsonProperty("NumberLoadedRows")
    private Long numberLoadedRows;

    /** 被过滤行数（质量不合格） */
    @JsonProperty("NumberFilteredRows")
    private Long numberFilteredRows;

    /** 未选中行数 */
    @JsonProperty("NumberUnselectedRows")
    private Long numberUnselectedRows;

    /** 写入字节数 */
    @JsonProperty("LoadBytes")
    private Long loadBytes;

    /** 导入耗时（毫秒） */
    @JsonProperty("LoadTimeMs")
    private Long loadTimeMs;
}
