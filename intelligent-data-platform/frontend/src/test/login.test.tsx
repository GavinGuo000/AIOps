/**
 * 登录页测试：表单校验 / 登录成功跳转 / 登录失败错误提示
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/api/auth', () => ({
  login: vi.fn(),
  logout: vi.fn(),
  getMe: vi.fn(),
}));

import * as authApi from '@/api/auth';
import LoginPage from '@/pages/login/index';
import { useAuthStore } from '@/stores/auth';
import type { UserInfo } from '@/types/system';

const admin: UserInfo = {
  id: 1,
  username: 'admin',
  nickname: '管理员',
  roles: ['admin'],
  permissions: ['*'],
};

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<div>工作台页面</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function fillAndSubmit(username: string, password: string) {
  fireEvent.change(screen.getByPlaceholderText('用户名（默认 admin）'), { target: { value: username } });
  fireEvent.change(screen.getByPlaceholderText('密码（默认 admin123）'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: /登\s*录/ }));
}

beforeEach(() => {
  localStorage.clear();
  useAuthStore.getState().clearAuth();
  vi.clearAllMocks();
});

describe('登录页', () => {
  it('空表单提交展示必填校验错误且不发起请求', async () => {
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: /登\s*录/ }));

    expect(await screen.findByText('请输入用户名')).toBeInTheDocument();
    expect(await screen.findByText('请输入密码')).toBeInTheDocument();
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it('密码过短展示长度校验错误', async () => {
    renderLogin();
    fillAndSubmit('admin', '123');

    expect(await screen.findByText('密码至少 6 位')).toBeInTheDocument();
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it('登录成功写入 token 并跳转工作台', async () => {
    vi.mocked(authApi.login).mockResolvedValue({ token: 'tk-login', expiresIn: 720, user: admin });
    renderLogin();
    fillAndSubmit('admin', 'admin123');

    expect(await screen.findByText('工作台页面')).toBeInTheDocument();
    expect(authApi.login).toHaveBeenCalledWith({ username: 'admin', password: 'admin123' });
    expect(useAuthStore.getState().token).toBe('tk-login');
    expect(useAuthStore.getState().user?.username).toBe('admin');
  });

  it('登录失败展示错误 Alert 并停留在登录页', async () => {
    vi.mocked(authApi.login).mockRejectedValue(new Error('用户名或密码错误'));
    renderLogin();
    fillAndSubmit('admin', 'wrong-password');

    expect(await screen.findByText('登录失败')).toBeInTheDocument();
    expect(screen.getByText('用户名或密码错误')).toBeInTheDocument();
    expect(screen.queryByText('工作台页面')).toBeNull();
    expect(useAuthStore.getState().token).toBeNull();
  });
});
