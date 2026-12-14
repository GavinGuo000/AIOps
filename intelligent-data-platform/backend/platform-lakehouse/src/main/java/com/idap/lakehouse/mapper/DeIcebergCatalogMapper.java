package com.idap.lakehouse.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.lakehouse.entity.DeIcebergCatalog;
import org.apache.ibatis.annotations.Mapper;

/**
 * Iceberg Catalog Mapper。
 */
@Mapper
public interface DeIcebergCatalogMapper extends BaseMapper<DeIcebergCatalog> {
}
