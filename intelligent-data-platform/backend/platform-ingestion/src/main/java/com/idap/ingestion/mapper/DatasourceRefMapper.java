package com.idap.ingestion.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.ingestion.entity.DatasourceRef;
import org.apache.ibatis.annotations.Mapper;

/**
 * 数据源只读引用 Mapper（仅 select，写入归属 datasource 模块）。
 */
@Mapper
public interface DatasourceRefMapper extends BaseMapper<DatasourceRef> {
}
