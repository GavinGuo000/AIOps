package com.idap.system.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 操作日志（sys_operation_log）。
 * 日志类表：不带 deleted/update 公共字段；保留周期默认 90 天（归档脚本见 scripts/migration）。
 */
@Data
@TableName("sys_operation_log")
public class SysOperationLog implements Serializable {

    /** 主键（雪花 ID） */
    @TableId(type = IdType.ASSIGN_ID)
    private Long id;

    /** 操作人用户 ID */
    private Long userId;

    /** 操作人用户名 */
    private String username;

    /** 业务模块（注解声明，如 系统管理/数据源管理） */
    private String module;

    /** 操作描述（注解声明，如 创建用户） */
    private String operation;

    /** 目标方法（类名#方法名） */
    private String method;

    /** 请求 URI */
    private String requestUri;

    /** 请求方法（GET/POST/PUT/DELETE） */
    private String requestMethod;

    /** 请求参数（JSON，密码脱敏，截断存储） */
    private String requestParam;

    /** 客户端 IP */
    private String ip;

    /** 结果状态：1 成功，0 失败 */
    private Integer status;

    /** 失败原因（截断存储） */
    private String errorMsg;

    /** 耗时（毫秒） */
    private Long costMs;

    /** 操作时间 */
    private OffsetDateTime createTime;
}
