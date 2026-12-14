package com.idap.ingestion.dto;

import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 采集任务异常日志（GET /ingestion/tasks/{id}/logs）。
 * 来自 Flink REST /jobs/{id}/exceptions；未提交时仅返回平台记录的 lastError。
 */
@Data
public class TaskLogVO implements Serializable {

    /** Flink 运行时 JobID */
    private String flinkJobId;

    /** 根异常堆栈（root-exception） */
    private String rootException;

    /** 根异常是否被截断 */
    private boolean truncated;

    /** 异常时间戳（毫秒） */
    private Long timestamp;

    /** 历史异常摘要（exceptionHistory.entries） */
    private List<ExceptionEntry> exceptionHistory;

    /** 平台记录的最近异常信息 */
    private String lastError;

    /** 历史异常条目 */
    @Data
    public static class ExceptionEntry implements Serializable {

        /** 异常名称/摘要 */
        private String exceptionName;

        /** 发生时间戳（毫秒） */
        private Long timestamp;

        /** 堆栈（截断保留前 2000 字符） */
        private String stacktrace;
    }
}
