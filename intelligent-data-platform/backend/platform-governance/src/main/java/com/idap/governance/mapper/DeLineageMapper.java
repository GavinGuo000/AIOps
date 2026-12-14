package com.idap.governance.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.governance.entity.DeLineage;
import org.apache.ibatis.annotations.Mapper;

/**
 * 血缘边 Mapper（只读）。
 */
@Mapper
public interface DeLineageMapper extends BaseMapper<DeLineage> {
}
