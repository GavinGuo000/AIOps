package com.idap.streaming.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.streaming.entity.DeFlinkJob;
import org.apache.ibatis.annotations.Mapper;

/**
 * Flink 作业 Mapper。
 */
@Mapper
public interface DeFlinkJobMapper extends BaseMapper<DeFlinkJob> {
}
