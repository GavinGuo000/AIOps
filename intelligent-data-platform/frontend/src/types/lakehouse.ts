/**
 * Iceberg 湖仓类型（契约 §9 lakehouse，字段对齐 de_iceberg_catalog/de_iceberg_table）
 */

/** Catalog 查询条件 */
export interface CatalogQuery {
  name?: string;
  type?: string;
}

/** Catalog 新增/编辑表单 */
export interface CatalogForm {
  name: string;
  /** JDBC/HADOOP/HIVE（契约固定 JDBC + MinIO） */
  type: string;
  /** jdbc:postgresql://postgres:5432/iceberg_catalog */
  uri: string;
  /** s3://warehouse/ */
  warehouse: string;
  s3Endpoint?: string;
  /** 附加属性（s3.path-style-access=true 等；密钥不落库） */
  properties?: Record<string, string>;
  description?: string;
  status?: number;
}

/** 湖仓 SQL 查询请求（POST /lakehouse/query） */
export interface LakehouseQueryRequest {
  catalogId?: number;
  sql: string;
  limit?: number;
}

/** 表维护动作：合并小文件 / 快照过期 / 孤儿文件清理 */
export type MaintenanceAction = 'COMPACT' | 'EXPIRE_SNAPSHOTS' | 'REMOVE_ORPHAN_FILES';

/** 表维护请求（POST /lakehouse/tables/{id}/maintenance） */
export interface MaintenanceRequest {
  action: MaintenanceAction;
  /** 保留最近 N 个快照（EXPIRE_SNAPSHOTS） */
  retainLast?: number;
  /** 过期阈值（毫秒） */
  olderThanMs?: number;
}

/** 表维护结果 */
export interface MaintenanceResult {
  success?: boolean;
  action?: string;
  message?: string;
  detail?: string;
}