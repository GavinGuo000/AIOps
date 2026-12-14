/**
 * 任务调度 API（契约 §9：/scheduler/tasks CRUD、POST /{id}/trigger、GET /scheduler/status）
 * Java platform-scheduler 代理 DolphinScheduler REST；未配置 DS 时 status 返回 connected:false。
 * 响应 camelCase（Java DTO）。
 */
import { del, get, post, put } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type { SchedulerStatus, SchedulerTask, SchedulerTaskPayload, SchedulerTaskQuery } from '@/types/scheduler';

/** 调度任务分页列表 */
export function listSchedulerTasks(params: PageParams<SchedulerTaskQuery>): Promise<PageResult<SchedulerTask>> {
  return get('/scheduler/tasks', params);
}

/** 调度任务详情 */
export function getSchedulerTask(id: number): Promise<SchedulerTask> {
  return get(`/scheduler/tasks/${id}`);
}

/** 创建调度任务 */
export function createSchedulerTask(payload: SchedulerTaskPayload): Promise<SchedulerTask> {
  return post('/scheduler/tasks', payload);
}

/** 更新调度任务 */
export function updateSchedulerTask(id: number, payload: SchedulerTaskPayload): Promise<SchedulerTask> {
  return put(`/scheduler/tasks/${id}`, payload);
}

/** 删除调度任务 */
export function deleteSchedulerTask(id: number): Promise<void> {
  return del(`/scheduler/tasks/${id}`);
}

/** 立即触发一次执行 */
export function triggerSchedulerTask(id: number): Promise<Record<string, unknown>> {
  return post(`/scheduler/tasks/${id}/trigger`);
}

/** DS 连接状态（未配置/不可达 connected:false） */
export function getSchedulerStatus(): Promise<SchedulerStatus> {
  return get('/scheduler/status');
}