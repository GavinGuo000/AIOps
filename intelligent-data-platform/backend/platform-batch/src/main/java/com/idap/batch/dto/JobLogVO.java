package com.idap.batch.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 作业日志条目（与前端 JobLog 对象形态对齐）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class JobLogVO implements Serializable {

    /** 时间戳（毫秒） */
    private Long timestamp;

    /** 级别 */
    private String level;

    /** 内容 */
    private String message;
}
