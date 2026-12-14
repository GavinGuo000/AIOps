/**
 * auth store 测试：登录写入/持久化、权限判断、退出清理
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// 隔离 API 层，避免真实网络请求
vi.mock('@/api/auth', () => ({
  login: vi.fn(),
  logout: vi.fn(),
  getMe: vi.fn(),
}));

import * as authApi from '@/api/auth';
import { useAuthStore } from '@/stores/auth';
import type { UserInfo } from '@/types/system';

const viewer: UserInfo = {
  id: 2,
  username: 'viewer',
  nickname: '访客',
  roles: ['viewer'],
  permissions: ['system:user:list'],
};

beforeEach(() => {
  localStorage.clear();
  useAuthStore.getState().clearAuth();
  vi.clearAllMocks();
});

describe('auth store', () => {
  it('登录成功后写入 token/user/permissions 并持久化到 localStorage', async () => {
    vi.mocked(authApi.login).mockResolvedValue({ token: 'tk-1', expiresIn: 720, user: viewer });

    await useAuthStore.getState().login('viewer', '123456');

    const state = useAuthStore.getState();
    expect(authApi.login).toHaveBeenCalledWith({ username: 'viewer', password: '123456' });
    expect(state.token).toBe('tk-1');
    expect(state.user?.username).toBe('viewer');
    expect(state.permissions).toEqual(['system:user:list']);

    // persist 中间件写入 localStorage
    const persisted = JSON.parse(localStorage.getItem('idap-auth') ?? '{}');
    expect(persisted.state.token).toBe('tk-1');
    expect(persisted.state.user.username).toBe('viewer');
  });

  it('hasPermission：精确匹配 / 空编码 / * 通配 / admin 角色', () => {
    useAuthStore.getState().setAuth('tk', viewer);
    expect(useAuthStore.getState().hasPermission('system:user:list')).toBe(true);
    expect(useAuthStore.getState().hasPermission('system:user:delete')).toBe(false);
    // 未指定编码视为无需权限
    expect(useAuthStore.getState().hasPermission()).toBe(true);

    // * 通配全部权限
    useAuthStore.getState().setAuth('tk', { ...viewer, permissions: ['*'] });
    expect(useAuthStore.getState().hasPermission('de:datasource:edit')).toBe(true);

    // admin 角色拥有全部权限
    useAuthStore.getState().setAuth('tk', { ...viewer, roles: ['admin'], permissions: [] });
    expect(useAuthStore.getState().hasPermission('system:user:delete')).toBe(true);
  });

  it('logout 调用注销接口并清理认证态（接口失败也清理）', async () => {
    useAuthStore.getState().setAuth('tk', viewer);
    vi.mocked(authApi.logout).mockRejectedValue(new Error('network down'));

    await useAuthStore.getState().logout();

    const state = useAuthStore.getState();
    expect(authApi.logout).toHaveBeenCalled();
    expect(state.token).toBeNull();
    expect(state.user).toBeNull();
    expect(state.permissions).toEqual([]);
  });
});
