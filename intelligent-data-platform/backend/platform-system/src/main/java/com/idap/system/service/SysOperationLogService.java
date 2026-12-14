package com.idap.system.service;

import com.idap.common.api.PageResult;
import com.idap.system.dto.LogQuery;
import com.idap.system.entity.SysOperationLog;

/**
 * 操作日志服务（契约 §9：/system/logs 查询；写入由 @OperationLog 切面完成）。
 */
public interface SysOperationLogService {

    /** 分页查询操作日志 */
    PageResult<SysOperationLog> page(LogQuery query);

    /** 写入操作日志（切面调用） */
    void save(SysOperationLog operationLog);
}
