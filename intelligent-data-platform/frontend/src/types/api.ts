/**
 * 通用 API 类型（契约 §5 统一响应与分页）
 */

/** 统一响应包装 R<T>：Java 与 Python 服务一致 */
export interface R<T> {
  /** 业务码：200 成功；400xx 业务错误；40100 未认证；40300 无权限；40400 不存在；50300 服务未连接；50000 内部错误 */
  code: number;
  message: string;
  data: T;
  timestamp: number;
  traceId: string;
}

/** 分页响应 data 结构：{records, total, page, size} */
export interface PageResult<T> {
  records: T[];
  total: number;
  page: number;
  size: number;
}

/** 分页请求基础参数：page 从 1 开始 */
export interface PageQuery {
  page: number;
  size: number;
}

/** 业务查询 + 分页组合 */
export type PageParams<Q> = Q & PageQuery;

/** 通用选项（下拉/单选等） */
export interface Option<V = string> {
  label: string;
  value: V;
}
