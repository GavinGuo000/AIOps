/**
 * 分页查询通用 hook：封装 加载/错误/分页/查询/重置/刷新，供 SearchTable 与业务页面复用
 * - 竞态保护：序号丢弃过期响应
 * - fetcher 用 ref 保存最新引用，避免页面内联函数导致重复请求
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PageParams, PageResult } from '@/types/api';

export interface UseTableOptions<Q> {
  /** 默认查询条件（重置时恢复） */
  defaultQuery?: Partial<Q>;
  /** 默认每页条数 */
  defaultPageSize?: number;
  /** 是否挂载后立即加载，默认 true */
  immediate?: boolean;
}

export interface TablePagination {
  current: number;
  pageSize: number;
  total: number;
  showSizeChanger: boolean;
  showTotal: (total: number) => string;
  onChange: (page: number, size: number) => void;
}

export function useTable<T, Q = Record<string, unknown>>(
  fetcher: (query: PageParams<Q>) => Promise<PageResult<T>>,
  options: UseTableOptions<Q> = {},
) {
  const { defaultQuery = {} as Partial<Q>, defaultPageSize = 10, immediate = true } = options;

  const [query, setQuery] = useState<Partial<Q>>(defaultQuery);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(defaultPageSize);
  const [data, setData] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 最新 fetcher / 查询状态引用，保证 load 回调稳定
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const stateRef = useRef({ query, page, size });
  stateRef.current = { query, page, size };
  // 请求序号：丢弃过期响应，避免快速翻页/查询时旧数据覆盖新数据
  const seqRef = useRef(0);

  const load = useCallback(async (p: number, s: number, q: Partial<Q>) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetcherRef.current({ ...q, page: p, size: s } as PageParams<Q>);
      if (seq !== seqRef.current) return;
      setData(res?.records ?? []);
      setTotal(res?.total ?? 0);
    } catch (e) {
      if (seq !== seqRef.current) return;
      // 错误提示已由 axios 拦截器统一弹出，这里仅记录用于页面内错误态展示
      setError(e instanceof Error ? e.message : '数据加载失败');
      setData([]);
      setTotal(0);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  // 挂载后立即加载
  useEffect(() => {
    if (immediate) {
      void load(1, defaultPageSize, defaultQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 按新查询条件搜索（回到第一页） */
  const search = useCallback(
    (q: Partial<Q>) => {
      setQuery(q);
      setPage(1);
      void load(1, stateRef.current.size, q);
    },
    [load],
  );

  /** 重置为默认查询条件 */
  const reset = useCallback(() => {
    setQuery(defaultQuery);
    setPage(1);
    void load(1, stateRef.current.size, defaultQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  /** 按当前条件刷新 */
  const refresh = useCallback(() => {
    const { query: q, page: p, size: s } = stateRef.current;
    void load(p, s, q);
  }, [load]);

  /** 翻页 / 修改每页条数 */
  const changePage = useCallback(
    (p: number, s: number) => {
      setPage(p);
      setSize(s);
      void load(p, s, stateRef.current.query);
    },
    [load],
  );

  const pagination: TablePagination = {
    current: page,
    pageSize: size,
    total,
    showSizeChanger: true,
    showTotal: (t) => `共 ${t} 条`,
    onChange: changePage,
  };

  return { data, total, page, size, loading, error, query, pagination, search, reset, refresh };
}
