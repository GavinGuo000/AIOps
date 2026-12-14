/**
 * 路由守卫（契约 §6：路由守卫 + 权限路由）
 * - RequireAuth：未登录重定向 /login，并记录来源路径便于回跳
 * - PermissionGuard：meta.permission 校验，无权限展示 403
 */
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Button, Result } from 'antd';
import { useAuthStore } from '@/stores/auth';

/** 登录守卫：未登录跳转登录页 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.token);
  const location = useLocation();
  if (!token) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}

/** 权限守卫：校验路由 meta.permission */
export function PermissionGuard({ code, children }: { code?: string; children: ReactNode }) {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  if (!hasPermission(code)) {
    return (
      <Result
        status="403"
        title="403"
        subTitle="抱歉，您没有权限访问该页面，请联系管理员分配权限。"
        extra={
          <Button type="primary" href="/dashboard">
            返回工作台
          </Button>
        }
      />
    );
  }
  return <>{children}</>;
}
