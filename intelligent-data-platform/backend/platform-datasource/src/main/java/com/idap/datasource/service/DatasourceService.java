package com.idap.datasource.service;

import com.idap.common.api.PageResult;
import com.idap.datasource.dto.ColumnInfo;
import com.idap.datasource.dto.DatasourceQuery;
import com.idap.datasource.dto.DatasourceRequest;
import com.idap.datasource.dto.DatasourceTestResult;
import com.idap.datasource.dto.DatasourceVO;
import com.idap.datasource.dto.TableInfo;

import java.util.List;

/**
 * 数据源服务（契约 §9：/datasources CRUD、test、databases/tables/columns）。
 */
public interface DatasourceService {

    /** 分页查询（响应脱敏密码） */
    PageResult<DatasourceVO> page(DatasourceQuery query);

    /** 详情（脱敏） */
    DatasourceVO getById(Long id);

    /** 创建 */
    Long create(DatasourceRequest request);

    /** 更新（密码留空保留原值） */
    void update(Long id, DatasourceRequest request);

    /** 逻辑删除 */
    void delete(Long id);

    /** JDBC 连接测试（DriverManager，结果回填 last_test_*） */
    DatasourceTestResult test(Long id);

    /** 数据库列表（DatabaseMetaData.getCatalogs） */
    List<String> databases(Long id);

    /** 表列表（DatabaseMetaData.getTables） */
    List<TableInfo> tables(Long id, String database);

    /** 字段列表（DatabaseMetaData.getColumns + getPrimaryKeys） */
    List<ColumnInfo> columns(Long id, String database, String table);
}
