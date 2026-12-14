package com.idap.system.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.system.entity.SysOperationLog;
import org.apache.ibatis.annotations.Mapper;

/**
 * 操作日志 Mapper。
 */
@Mapper
public interface SysOperationLogMapper extends BaseMapper<SysOperationLog> {
}
