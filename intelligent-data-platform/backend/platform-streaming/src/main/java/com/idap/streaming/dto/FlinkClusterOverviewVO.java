package com.idap.streaming.dto;

import lombok.Data;

import java.io.Serializable;

/**
 * Flink 集群概览（GET /streaming/flink/overview，与前端 FlinkClusterOverview 对齐）。
 * REST 不可达时 connected=false，禁止假数据。
 */
@Data
public class FlinkClusterOverviewVO implements Serializable {

    /** 集群是否可达 */
    private boolean connected;

    /** TaskManager 数量 */
    private Integer taskManagers;

    /** 总 Slot 数 */
    private Integer slotsTotal;

    /** 可用 Slot 数 */
    private Integer slotsAvailable;

    /** 运行中作业数 */
    private Integer jobsRunning;

    /** 已完成作业数 */
    private Integer jobsFinished;

    /** 失败作业数 */
    private Integer jobsFailed;

    /** Flink 版本 */
    private String flinkVersion;

    /** 不可达原因 */
    private String message;
}
