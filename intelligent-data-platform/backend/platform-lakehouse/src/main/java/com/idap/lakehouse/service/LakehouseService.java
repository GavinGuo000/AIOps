package com.idap.lakehouse.service;

import com.idap.common.api.PageResult;
import com.idap.lakehouse.dto.CatalogQuery;
import com.idap.lakehouse.dto.CatalogRequest;
import com.idap.lakehouse.dto.CatalogVO;
import com.idap.lakehouse.dto.LakehouseQueryRequest;
import com.idap.lakehouse.dto.MaintenanceRequest;
import com.idap.lakehouse.dto.MaintenanceResultVO;
import com.idap.lakehouse.dto.QueryResultVO;
import com.idap.lakehouse.dto.TableQuery;
import com.idap.lakehouse.dto.TableRequest;
import com.idap.lakehouse.dto.TableVO;

import java.util.List;
import java.util.Map;

/**
 * 湖仓服务（契约 §9 lakehouse：/lakehouse/catalogs CRUD、databases/tables、
 * 表详情 schema/partitions/snapshots、query、preview、maintenance）。
 */
public interface LakehouseService {

    /* ---------- Catalog ---------- */

    /** Catalog 分页 */
    PageResult<CatalogVO> catalogPage(CatalogQuery query);

    /** Catalog 详情 */
    CatalogVO catalogGet(Long id);

    /** 创建 Catalog */
    CatalogVO catalogCreate(CatalogRequest request);

    /** 更新 Catalog */
    CatalogVO catalogUpdate(Long id, CatalogRequest request);

    /** 删除 Catalog（存在登记表时禁止） */
    void catalogDelete(Long id);

    /** Catalog 下命名空间（库）列表（Iceberg API 实时） */
    List<String> databases(Long catalogId);

    /** 库下表列表（Iceberg 实时 ∪ 登记信息） */
    List<TableVO> tables(Long catalogId, String database);

    /* ---------- 表 ---------- */

    /** 表登记分页 */
    PageResult<TableVO> tablePage(TableQuery query);

    /** 登记表（可达时同步 schema/快照） */
    TableVO tableCreate(TableRequest request);

    /** 更新登记 */
    TableVO tableUpdate(Long id, TableRequest request);

    /** 删除登记（不删 Iceberg 数据） */
    void tableDelete(Long id);

    /** 表详情：schema/partitions/snapshots（Iceberg API 实时） */
    TableVO tableDetail(Long id);

    /** 数据预览（Parquet 扫描 limit） */
    QueryResultVO preview(Long id, int limit);

    /**
     * 按 catalog + 表名抽样（governance 质量规则内存评估复用，避免跨模块重复扫描实现）。
     *
     * @param catalogId 可为 null（取第一个启用 Catalog）
     * @return 行数据（列名 → 值），扫描失败抛 50300
     */
    List<Map<String, Object>> sampleRows(Long catalogId, String database, String table, int limit);

    /** 湖仓查询（仅单表投影 SELECT） */
    QueryResultVO query(LakehouseQueryRequest request);

    /** 表维护（Spark REST 提交 SparkSqlRunnerJob 维护模板） */
    MaintenanceResultVO maintenance(Long id, MaintenanceRequest request);
}
