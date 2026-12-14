/**
 * 路由守卫测试：未登录重定向 /login；权限路由 403
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { PermissionGuard, RequireAuth } from '@/router/guard';
import { useAuthStore } from '@/stores/auth';
import type { UserInfo } from '@/types/system';

const baseUser: UserInfo = {
  id: 1,
  username: 'tester',
  nickname: '测试员',
  roles: ['tester'],
  permissions: [],
};

function renderProtected(ui: ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/protected']}>
      <Routes>
        <Route path="/login" element={<div>登录页</div>} />
        <Route path="/protected" element={ui} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useAuthStore.getState().clearAuth();
});

describe('路由守卫', () => {
  it('未登录访问受保护路由重定向到 /login', () => {
    renderProtected(
      <RequireAuth>
        <div>受保护内容</div>
      </RequireAuth>,
    );
    expect(screen.getByText('登录页')).toBeInTheDocument();
    expect(screen.queryByText('受保护内容')).toBeNull();
  });

  it('已登录可访问受保护路由', () => {
    useAuthStore.getState().setAuth('tk', baseUser);
    renderProtected(
      <RequireAuth>
        <div>受保护内容</div>
      </RequireAuth>,
    );
    expect(screen.getByText('受保护内容')).toBeInTheDocument();
    expect(screen.queryByText('登录页')).toBeNull();
  });

  it('无权限访问权限路由展示 403', () => {
    useAuthStore.getState().setAuth('tk', baseUser);
    renderProtected(
      <PermissionGuard code="system:user:list">
        <div>用户列表</div>
      </PermissionGuard>,
    );
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(screen.queryByText('用户列表')).toBeNull();
  });

  it('有权限时正常渲染权限路由内容', () => {
    useAuthStore.getState().setAuth('tk', { ...baseUser, permissions: ['system:user:list'] });
    renderProtected(
      <PermissionGuard code="system:user:list">
        <div>用户列表</div>
      </PermissionGuard>,
    );
    expect(screen.getByText('用户列表')).toBeInTheDocument();
  });
});
