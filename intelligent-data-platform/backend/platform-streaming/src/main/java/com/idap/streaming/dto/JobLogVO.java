package com.idap.streaming.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 作业日志条目（GET /streaming/jobs/{id}/logs，与前端 JobLog 对象形态对齐）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class JobLogVO implements Serializable {

    /** 事件时间戳（毫秒，0 表示未知） */
    private Long timestamp;

    /** 级别：ERROR/INFO */
    private String level;

    /** 日志内容（异常栈截断至 4000 字符） */
    private String message;
}
