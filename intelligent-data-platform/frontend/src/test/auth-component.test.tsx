/**
 * 按钮级权限组件 Auth 测试
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Auth from '@/components/Auth';
import { useAuthStore } from '@/stores/auth';
import type { UserInfo } from '@/types/system';

const baseUser: UserInfo = {
  id: 1,
  username: 'tester',
  nickname: '测试员',
  roles: ['tester'],
  permissions: [],
};

beforeEach(() => {
  localStorage.clear();
  useAuthStore.getState().clearAuth();
});

describe('Auth 权限组件', () => {
  it('有权限时渲染子节点', () => {
    useAuthStore.getState().setAuth('tk', { ...baseUser, permissions: ['system:user:create'] });
    render(
      <Auth code="system:user:create">
        <button>新增</button>
      </Auth>,
    );
    expect(screen.getByRole('button', { name: '新增' })).toBeInTheDocument();
  });

  it('无权限时不渲染子节点', () => {
    useAuthStore.getState().setAuth('tk', { ...baseUser, permissions: ['system:user:list'] });
    render(
      <Auth code="system:user:create">
        <button>新增</button>
      </Auth>,
    );
    expect(screen.queryByRole('button', { name: '新增' })).toBeNull();
  });

  it('无权限时渲染 fallback 降级内容', () => {
    useAuthStore.getState().setAuth('tk', baseUser);
    render(
      <Auth code="system:user:delete" fallback={<span>无权限</span>}>
        <button>删除</button>
      </Auth>,
    );
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
    expect(screen.getByText('无权限')).toBeInTheDocument();
  });

  it('未指定 code 时始终渲染', () => {
    render(
      <Auth>
        <span>公开内容</span>
      </Auth>,
    );
    expect(screen.getByText('公开内容')).toBeInTheDocument();
  });
});
