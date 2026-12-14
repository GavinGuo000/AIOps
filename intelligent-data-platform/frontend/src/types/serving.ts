/**
 * Doris 数据服务类型（契约 §9 serving：查询/历史/Stream Load）
 */

/** 查询历史查询条件 */
export interface QueryHistoryQuery {
  database?: string;
  username?: string;
  status?: string;
}

/** Stream Load 写入请求（POST /serving/stream-load，FE 8030 HTTP PUT） */
export interface StreamLoadRequest {
  database: string;
  table: string;
  /** 数据格式：json/csv */
  format?: 'json' | 'csv';
  /** 数据内容（JSON 数组/对象 或 CSV 文本） */
  data: string;
  /** 导入标签（幂等去重，可选） */
  label?: string;
  /** CSV 列映射（可选） */
  columns?: string;
  /** CSV 列分隔符（默认逗号） */
  columnSeparator?: string;
  /** 附加 Stream Load 属性（strict_mode 等） */
  properties?: Record<string, string>;
}

/** Stream Load 结果（对齐 Doris 返回字段 camelCase） */
export interface StreamLoadResult {
  /** Success / Fail */
  status?: string;
  message?: string;
  label?: string;
  txnId?: number;
  numberTotalRows?: number;
  numberLoadedRows?: number;
  numberFilteredRows?: number;
  numberUnselectedRows?: number;
  loadBytes?: number;
  loadTimeMs?: number;
}