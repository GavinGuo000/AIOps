/**
 * axios client 拦截器测试：
 * Bearer 注入 / R<T> 解包 / 业务错误抛错并提示 / 401 清 token 跳登录 / 网络与服务未连接错误
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosResponse } from 'axios';

// 隔离认证 API（打断 store ↔ client 循环依赖的网络路径）
vi.mock('@/api/auth', () => ({
  login: vi.fn(),
  logout: vi.fn(),
  getMe: vi.fn(),
}));
// 隔离登录跳转（jsdom 不支持真实导航）
vi.mock('@/utils/navigation', () => ({
  redirectToLogin: vi.fn(),
}));
//  spy antd message，断言错误提示
vi.mock('antd', async (importOriginal) => {
  const antd = await importOriginal<typeof import('antd')>();
  return {
    ...antd,
    message: { ...antd.message, error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() },
  };
});

import { message } from 'antd';
import client, { BizError, get } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { redirectToLogin } from '@/utils/navigation';
import type { UserInfo } from '@/types/system';

const baseUser: UserInfo = {
  id: 1,
  username: 'tester',
  nickname: '测试员',
  roles: ['tester'],
  permissions: [],
};

/** 用自定义 adapter 替换真实网络层 */
function mockAdapter() {
  const adapter = vi.fn();
  client.defaults.adapter = adapter;
  return adapter;
}

function okResponse(data: unknown): AxiosResponse {
  return { data, status: 200, statusText: 'OK', headers: {}, config: {} as never };
}

beforeEach(() => {
  localStorage.clear();
  useAuthStore.getState().clearAuth();
});

describe('client 拦截器', () => {
  it('请求注入 Bearer token，响应解包 R.data', async () => {
    useAuthStore.getState().setAuth('tk-abc', baseUser);
    const adapter = mockAdapter();
    adapter.mockResolvedValue(
      okResponse({ code: 200, message: 'success', data: { records: [], total: 0 }, timestamp: 1, traceId: 't1' }),
    );

    const res = await get<{ records: unknown[]; total: number }>('/system/users', { page: 1, size: 10 });

    const config = adapter.mock.calls[0][0];
    expect(config.headers.Authorization).toBe('Bearer tk-abc');
    expect(config.baseURL).toBe('/api/v1');
    expect(config.params).toEqual({ page: 1, size: 10 });
    // 拦截器已解包，直接拿到 data
    expect(res).toEqual({ records: [], total: 0 });
  });

  it('code!=200 抛 BizError 并 message.error', async () => {
    const adapter = mockAdapter();
    adapter.mockResolvedValue(
      okResponse({ code: 40000, message: '参数错误', data: null, timestamp: 1, traceId: 't2' }),
    );

    await expect(get('/system/users')).rejects.toMatchObject({
      name: 'BizError',
      code: 40000,
      message: '参数错误',
      traceId: 't2',
    });
    expect(message.error).toHaveBeenCalledWith('参数错误');
  });

  it('HTTP 401 清空 token 并跳转登录', async () => {
    useAuthStore.getState().setAuth('tk-expired', baseUser);
    const adapter = mockAdapter();
    adapter.mockRejectedValue(
      Object.assign(new Error('Unauthorized'), {
        isAxiosError: true,
        response: { status: 401, data: { code: 40100, message: '未认证' } },
      }),
    );

    await expect(get('/system/users')).rejects.toBeInstanceOf(BizError);
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(redirectToLogin).toHaveBeenCalled();
  });

  it('HTTP 200 但业务码 40100 同样清 token 跳登录', async () => {
    useAuthStore.getState().setAuth('tk-expired', baseUser);
    const adapter = mockAdapter();
    adapter.mockResolvedValue(
      okResponse({ code: 40100, message: '登录已过期', data: null, timestamp: 1, traceId: 't3' }),
    );

    await expect(get('/auth/me')).rejects.toMatchObject({ code: 40100 });
    expect(useAuthStore.getState().token).toBeNull();
    expect(redirectToLogin).toHaveBeenCalled();
  });

  it('网络异常提示并抛错', async () => {
    const adapter = mockAdapter();
    adapter.mockRejectedValue(new Error('Network Error'));

    await expect(get('/dashboard/overview')).rejects.toThrow('网络异常，无法连接服务器');
    expect(message.error).toHaveBeenCalledWith('网络异常，无法连接服务器');
  });

  it('503 服务未连接给出明确提示', async () => {
    const adapter = mockAdapter();
    adapter.mockRejectedValue(
      Object.assign(new Error('Service Unavailable'), {
        isAxiosError: true,
        response: { status: 503, data: { code: 50300 } },
      }),
    );

    await expect(get('/dashboard/overview')).rejects.toMatchObject({ code: 50300 });
    expect(message.error).toHaveBeenCalledWith('服务未连接或暂不可用');
  });
});
