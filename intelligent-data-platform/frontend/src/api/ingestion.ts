/**
 * 数据采集 API（契约 §9 ingestion：/ingestion/tasks CRUD + start/stop/status/logs）
 */
import { get, post, put, del } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type { IngestionTask, JobActionResult, JobLog, JobStatusInfo } from '@/types/datasource';
import type { IngestionTaskForm, IngestionTaskQuery } from '@/types/ingestion';

export function listTasks(params: PageParams<IngestionTaskQuery>): Promise<PageResult<IngestionTask>> {
  return get<PageResult<IngestionTask>>('/ingestion/tasks', params as Record<string, unknown>);
}

export function getTask(id: number): Promise<IngestionTask> {
  return get<IngestionTask>(`/ingestion/tasks/${id}`);
}

export function createTask(data: IngestionTaskForm): Promise<IngestionTask> {
  return post<IngestionTask>('/ingestion/tasks', data);
}

export function updateTask(id: number, data: IngestionTaskForm): Promise<IngestionTask> {
  return put<IngestionTask>(`/ingestion/tasks/${id}`, data);
}

export function deleteTask(id: number): Promise<void> {
  return del<void>(`/ingestion/tasks/${id}`);
}

/** 启动采集任务（后端提交 Flink CDC 作业） */
export function startTask(id: number): Promise<JobActionResult> {
  return post<JobActionResult>(`/ingestion/tasks/${id}/start`);
}

/** 停止采集任务 */
export function stopTask(id: number): Promise<JobActionResult> {
  return post<JobActionResult>(`/ingestion/tasks/${id}/stop`);
}

/** 运行时状态 */
export function getTaskStatus(id: number): Promise<JobStatusInfo> {
  return get<JobStatusInfo>(`/ingestion/tasks/${id}/status`);
}

/** 任务日志 */
export function getTaskLogs(id: number): Promise<JobLog[]> {
  return get<JobLog[]>(`/ingestion/tasks/${id}/logs`);
}