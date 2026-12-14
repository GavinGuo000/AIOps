/**
 * Dashboard API（契约 §9：GET /dashboard/overview 聚合真实统计）
 */
import { get } from './client';
import type { DashboardOverview } from '@/types/dashboard';

/** 首页总览：GET /api/v1/dashboard/overview */
export function getOverview(): Promise<DashboardOverview> {
  return get<DashboardOverview>('/dashboard/overview');
}
