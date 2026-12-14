package com.idap.scheduler.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 手动触发结果。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TriggerResultVO implements Serializable {

    /** 是否成功 */
    private Boolean success;

    /** DS 流程实例 ID */
    private Long processInstanceId;

    /** 提示信息 */
    private String message;
}
