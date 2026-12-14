/**
 * Doris 数据服务 API（契约 §9 serving）
 * 库表元数据 / SQL 查询（强制 SELECT+LIMIT+超时）/ 查询历史 / Stream Load
 */
import { get, post } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type {
  ColumnInfo,
  DatabaseInfo,
  DorisQueryRequest,
  QueryHistory,
  QueryResult,
  TableInfo,
} from '@/types/datasource';
import type { QueryHistoryQuery, StreamLoadRequest, StreamLoadResult } from '@/types/serving';

/** Doris 数据库列表 */
export function listDatabases(): Promise<(string | DatabaseInfo)[]> {
  return get<(string | DatabaseInfo)[]>('/serving/doris/databases');
}

/** 库下表列表 */
export function listTables(database: string): Promise<(string | TableInfo)[]> {
  return get<(string | TableInfo)[]>('/serving/doris/tables', { database });
}

/** 表结构 */
export function getTableSchema(database: string, table: string): Promise<ColumnInfo[]> {
  return get<ColumnInfo[]>('/serving/doris/table-schema', { database, table });
}

/** 执行查询（后端强制 SELECT 校验 + LIMIT + 超时，只读账号） */
export function executeQuery(data: DorisQueryRequest): Promise<QueryResult> {
  return post<QueryResult>('/serving/query', data);
}

/** 查询历史（分页） */
export function listQueryHistory(params: PageParams<QueryHistoryQuery>): Promise<PageResult<QueryHistory>> {
  return get<PageResult<QueryHistory>>('/serving/query-history', params as Record<string, unknown>);
}

/** Stream Load 写入（FE 8030 HTTP PUT，跟随 307 到 BE） */
export function streamLoad(data: StreamLoadRequest): Promise<StreamLoadResult> {
  return post<StreamLoadResult>('/serving/stream-load', data);
}