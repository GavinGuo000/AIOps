package com.idap.governance.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.governance.entity.DeMetadata;
import org.apache.ibatis.annotations.Mapper;

/**
 * 元数据 Mapper（只读）。
 */
@Mapper
public interface DeMetadataMapper extends BaseMapper<DeMetadata> {
}
