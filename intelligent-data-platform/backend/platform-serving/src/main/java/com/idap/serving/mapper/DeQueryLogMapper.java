package com.idap.serving.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.serving.entity.DeQueryLog;
import org.apache.ibatis.annotations.Mapper;

/**
 * Doris 查询历史 Mapper。
 */
@Mapper
public interface DeQueryLogMapper extends BaseMapper<DeQueryLog> {
}
