/**
 * 数据源管理 API（契约 §9 datasource）
 * CRUD + 连接测试 + 库/表/字段三级元数据浏览
 */
import { get, post, put, del } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type {
  ColumnInfo,
  DatabaseInfo,
  Datasource,
  DatasourceForm,
  DatasourceQuery,
  DatasourceTestResult,
  TableInfo,
} from '@/types/datasource';

/** 分页查询数据源 */
export function listDatasources(params: PageParams<DatasourceQuery>): Promise<PageResult<Datasource>> {
  return get<PageResult<Datasource>>('/datasources', params as Record<string, unknown>);
}

/** 数据源详情 */
export function getDatasource(id: number): Promise<Datasource> {
  return get<Datasource>(`/datasources/${id}`);
}

export function createDatasource(data: DatasourceForm): Promise<Datasource> {
  return post<Datasource>('/datasources', data);
}

export function updateDatasource(id: number, data: DatasourceForm): Promise<Datasource> {
  return put<Datasource>(`/datasources/${id}`, data);
}

export function deleteDatasource(id: number): Promise<void> {
  return del<void>(`/datasources/${id}`);
}

/** 连接测试（结果含 connected/message/costMs） */
export function testDatasource(id: number): Promise<DatasourceTestResult> {
  return post<DatasourceTestResult>(`/datasources/${id}/test`);
}

/** 数据库列表（后端可能返回字符串数组或对象数组，页面统一规范化） */
export function listDatabases(id: number): Promise<(string | DatabaseInfo)[]> {
  return get<(string | DatabaseInfo)[]>(`/datasources/${id}/databases`);
}

/** 表列表 */
export function listTables(id: number, database: string): Promise<(string | TableInfo)[]> {
  return get<(string | TableInfo)[]>(`/datasources/${id}/tables`, { database });
}

/** 字段列表 */
export function listColumns(id: number, database: string, table: string): Promise<ColumnInfo[]> {
  return get<ColumnInfo[]>(`/datasources/${id}/columns`, { database, table });
}