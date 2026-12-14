/**
 * Iceberg 湖仓 API（契约 §9 lakehouse）
 * catalogs CRUD / databases / tables / 表详情 / query / preview / maintenance
 */
import { get, post, put, del } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type { DatabaseInfo, IcebergCatalog, IcebergTable, QueryResult } from '@/types/datasource';
import type {
  CatalogForm,
  CatalogQuery,
  LakehouseQueryRequest,
  MaintenanceRequest,
  MaintenanceResult,
} from '@/types/lakehouse';

/* ---------------- Catalog 管理 ---------------- */

export function listCatalogs(params: PageParams<CatalogQuery>): Promise<PageResult<IcebergCatalog>> {
  return get<PageResult<IcebergCatalog>>('/lakehouse/catalogs', params as Record<string, unknown>);
}

export function getCatalog(id: number): Promise<IcebergCatalog> {
  return get<IcebergCatalog>(`/lakehouse/catalogs/${id}`);
}

export function createCatalog(data: CatalogForm): Promise<IcebergCatalog> {
  return post<IcebergCatalog>('/lakehouse/catalogs', data);
}

export function updateCatalog(id: number, data: CatalogForm): Promise<IcebergCatalog> {
  return put<IcebergCatalog>(`/lakehouse/catalogs/${id}`, data);
}

export function deleteCatalog(id: number): Promise<void> {
  return del<void>(`/lakehouse/catalogs/${id}`);
}

/* ---------------- 库 / 表浏览 ---------------- */

/** Catalog 下数据库（命名空间）列表 */
export function listDatabases(catalogId: number): Promise<(string | DatabaseInfo)[]> {
  return get<(string | DatabaseInfo)[]>(`/lakehouse/catalogs/${catalogId}/databases`);
}

/** 库下表列表（登记表含 id，供表详情/预览/维护使用） */
export function listTables(catalogId: number, database: string): Promise<(IcebergTable | string)[]> {
  return get<(IcebergTable | string)[]>(`/lakehouse/catalogs/${catalogId}/tables`, { database });
}

/** 表详情（schema/partitions/snapshots，运行时以 Iceberg API 为准） */
export function getTable(id: number): Promise<IcebergTable> {
  return get<IcebergTable>(`/lakehouse/tables/${id}`);
}

/* ---------------- 查询 / 预览 / 维护 ---------------- */

/** 湖仓 SQL 查询 */
export function query(data: LakehouseQueryRequest): Promise<QueryResult> {
  return post<QueryResult>('/lakehouse/query', data);
}

/** 表数据预览（Parquet 扫描 limit） */
export function previewTable(id: number, limit = 20): Promise<QueryResult> {
  return get<QueryResult>(`/lakehouse/tables/${id}/preview`, { limit });
}

/** 触发维护任务（compaction/快照过期/孤儿清理） */
export function maintenance(id: number, data: MaintenanceRequest): Promise<MaintenanceResult> {
  return post<MaintenanceResult>(`/lakehouse/tables/${id}/maintenance`, data);
}