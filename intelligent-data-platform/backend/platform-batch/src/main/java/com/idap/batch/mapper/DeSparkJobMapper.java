package com.idap.batch.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.batch.entity.DeSparkJob;
import org.apache.ibatis.annotations.Mapper;

/**
 * Spark 作业 Mapper。
 */
@Mapper
public interface DeSparkJobMapper extends BaseMapper<DeSparkJob> {
}
