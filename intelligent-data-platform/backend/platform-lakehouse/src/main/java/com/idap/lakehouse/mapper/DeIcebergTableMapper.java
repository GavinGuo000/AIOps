package com.idap.lakehouse.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.lakehouse.entity.DeIcebergTable;
import org.apache.ibatis.annotations.Mapper;

/**
 * Iceberg 表登记 Mapper。
 */
@Mapper
public interface DeIcebergTableMapper extends BaseMapper<DeIcebergTable> {
}
