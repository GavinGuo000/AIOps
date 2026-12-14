package com.idap.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.idap.common.api.PageResult;
import com.idap.system.dto.LogQuery;
import com.idap.system.entity.SysOperationLog;
import com.idap.system.mapper.SysOperationLogMapper;
import com.idap.system.service.SysOperationLogService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * 操作日志服务实现。
 */
@Service
@RequiredArgsConstructor
public class SysOperationLogServiceImpl implements SysOperationLogService {

    private final SysOperationLogMapper operationLogMapper;

    @Override
    public PageResult<SysOperationLog> page(LogQuery query) {
        LambdaQueryWrapper<SysOperationLog> wrapper = new LambdaQueryWrapper<SysOperationLog>()
                .like(StringUtils.hasText(query.getUsername()), SysOperationLog::getUsername, query.getUsername())
                .eq(StringUtils.hasText(query.getModule()), SysOperationLog::getModule, query.getModule())
                .like(StringUtils.hasText(query.getOperation()), SysOperationLog::getOperation, query.getOperation())
                .eq(query.getStatus() != null, SysOperationLog::getStatus, query.getStatus())
                .ge(query.getStartTime() != null, SysOperationLog::getCreateTime, query.getStartTime())
                .le(query.getEndTime() != null, SysOperationLog::getCreateTime, query.getEndTime())
                .orderByDesc(SysOperationLog::getCreateTime);
        Page<SysOperationLog> page = operationLogMapper.selectPage(query.toPage(), wrapper);
        return PageResult.of(page);
    }

    @Override
    public void save(SysOperationLog operationLog) {
        operationLogMapper.insert(operationLog);
    }
}
