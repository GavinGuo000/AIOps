/**
 * useTable 分页查询 hook 测试：初始加载 / 条件查询 / 错误态
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useTable } from '@/hooks/useTable';

interface Row {
  id: number;
}

describe('useTable', () => {
  it('挂载即加载数据并暴露分页信息', async () => {
    const fetcher = vi.fn().mockResolvedValue({ records: [{ id: 1 }], total: 1, page: 1, size: 10 });
    const { result } = renderHook(() => useTable<Row>(fetcher));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetcher).toHaveBeenCalledWith({ page: 1, size: 10 });
    expect(result.current.data).toEqual([{ id: 1 }]);
    expect(result.current.total).toBe(1);
    expect(result.current.pagination.current).toBe(1);
    expect(result.current.pagination.total).toBe(1);
    expect(result.current.error).toBeNull();
  });

  it('search 携带查询条件并回到第一页', async () => {
    const fetcher = vi.fn().mockResolvedValue({ records: [], total: 0, page: 1, size: 10 });
    const { result } = renderHook(() => useTable<Row, { username?: string }>(fetcher));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.search({ username: 'admin' });
    });

    await waitFor(() => expect(fetcher).toHaveBeenLastCalledWith({ username: 'admin', page: 1, size: 10 }));
    expect(result.current.query).toEqual({ username: 'admin' });
  });

  it('请求失败记录错误信息并清空数据', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('服务异常'));
    const { result } = renderHook(() => useTable<Row>(fetcher));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('服务异常');
    expect(result.current.data).toEqual([]);
    expect(result.current.total).toBe(0);
  });

  it('reset 恢复默认查询条件', async () => {
    const fetcher = vi.fn().mockResolvedValue({ records: [], total: 0, page: 1, size: 10 });
    const { result } = renderHook(() =>
      useTable<Row, { username?: string }>(fetcher, { defaultQuery: { username: 'default' } }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.search({ username: 'other' });
    });
    await waitFor(() => expect(fetcher).toHaveBeenLastCalledWith({ username: 'other', page: 1, size: 10 }));

    act(() => {
      result.current.reset();
    });
    await waitFor(() => expect(fetcher).toHaveBeenLastCalledWith({ username: 'default', page: 1, size: 10 }));
  });
});
