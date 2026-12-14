package com.idap.scheduler.dto;

import lombok.Data;

import java.io.Serializable;

/**
 * DolphinScheduler 连接状态（与前端 SchedulerStatus 对齐）。
 */
@Data
public class SchedulerStatusVO implements Serializable {

    /** 是否已配置且可达 */
    private boolean connected;

    /** DS 版本（可达时尽力获取） */
    private String version;

    /** 平台登记任务数 */
    private Integer taskCount;

    /** DS 服务地址 */
    private String baseUrl;

    /** 不可达/未配置原因 */
    private String message;
}
