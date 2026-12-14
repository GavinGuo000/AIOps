/**
 * 认证状态仓库（zustand + persist，契约 §6）
 * token/user/permissions 持久化到 localStorage；hasPermission 供路由守卫与按钮级权限使用
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import * as authApi from '@/api/auth';
import type { UserInfo } from '@/types/system';

interface AuthState {
  token: string | null;
  user: UserInfo | null;
  permissions: string[];
  /** 登录：调用后端接口并持久化认证态 */
  login: (username: string, password: string) => Promise<void>;
  /** 退出：尽力调用后端注销，无论成败都清理本地认证态 */
  logout: () => Promise<void>;
  /** 权限判断：admin 角色或 * 通配视为全部权限 */
  hasPermission: (code?: string) => boolean;
  /** 直接写入认证态（如 /auth/me 刷新） */
  setAuth: (token: string, user: UserInfo) => void;
  /** 清空认证态 */
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      permissions: [],

      async login(username, password) {
        const res = await authApi.login({ username, password });
        set({
          token: res.token,
          user: res.user,
          permissions: res.user?.permissions ?? [],
        });
      },

      async logout() {
        try {
          await authApi.logout();
        } catch {
          // 注销接口失败不阻塞本地清理（如 token 已过期）
        }
        get().clearAuth();
      },

      hasPermission(code) {
        if (!code) return true;
        const { permissions, user } = get();
        // admin 角色拥有全部权限（与后端种子数据约定一致）
        if (user?.roles?.includes('admin')) return true;
        return permissions.includes('*') || permissions.includes(code);
      },

      setAuth(token, user) {
        set({ token, user, permissions: user?.permissions ?? [] });
      },

      clearAuth() {
        set({ token: null, user: null, permissions: [] });
      },
    }),
    {
      name: 'idap-auth',
      // 仅持久化认证数据，不持久化方法
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        permissions: state.permissions,
      }),
    },
  ),
);
