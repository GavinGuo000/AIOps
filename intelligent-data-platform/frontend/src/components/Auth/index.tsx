/**
 * 按钮级权限组件（契约 §6）：<Auth code="system:user:create">...</Auth>
 * 无权限时不渲染子节点；可选 fallback 用于降级展示
 */
import type { ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';

export interface AuthProps {
  /** 权限编码，如 system:user:create；缺省视为无需权限 */
  code?: string;
  children: ReactNode;
  /** 无权限时的降级内容，默认不渲染 */
  fallback?: ReactNode;
}

export default function Auth({ code, children, fallback = null }: AuthProps) {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  if (!hasPermission(code)) return <>{fallback}</>;
  return <>{children}</>;
}
