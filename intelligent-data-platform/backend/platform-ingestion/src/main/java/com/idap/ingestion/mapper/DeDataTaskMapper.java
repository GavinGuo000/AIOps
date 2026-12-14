package com.idap.ingestion.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.ingestion.entity.DeDataTask;
import org.apache.ibatis.annotations.Mapper;

/**
 * 采集任务 Mapper。
 */
@Mapper
public interface DeDataTaskMapper extends BaseMapper<DeDataTask> {
}
