package com.idap.system.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.springframework.format.annotation.DateTimeFormat;

import java.time.OffsetDateTime;

/**
 * 操作日志分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class LogQuery extends PageQuery {

    /** 操作人用户名（模糊） */
    private String username;

    /** 业务模块 */
    private String module;

    /** 操作描述（模糊） */
    private String operation;

    /** 结果状态：1 成功，0 失败 */
    private Integer status;

    /** 起始时间（ISO-8601） */
    @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME)
    private OffsetDateTime startTime;

    /** 结束时间（ISO-8601） */
    @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME)
    private OffsetDateTime endTime;
}
