package com.idap.scheduler.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.scheduler.entity.DeSchedulerTask;
import org.apache.ibatis.annotations.Mapper;

/**
 * 调度任务 Mapper。
 */
@Mapper
public interface DeSchedulerTaskMapper extends BaseMapper<DeSchedulerTask> {
}
