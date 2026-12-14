/**
 * Spark 离线计算 API（契约 §9 batch：Standalone REST 6066 代理）
 * jobs CRUD + submit/stop/status/logs
 */
import { get, post, put, del } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type { BatchJob, JobActionResult, JobLog, JobStatusInfo } from '@/types/datasource';
import type { BatchJobForm, BatchJobQuery } from '@/types/batch';

export function listJobs(params: PageParams<BatchJobQuery>): Promise<PageResult<BatchJob>> {
  return get<PageResult<BatchJob>>('/batch/jobs', params as Record<string, unknown>);
}

export function getJob(id: number): Promise<BatchJob> {
  return get<BatchJob>(`/batch/jobs/${id}`);
}

export function createJob(data: BatchJobForm): Promise<BatchJob> {
  return post<BatchJob>('/batch/jobs', data);
}

export function updateJob(id: number, data: BatchJobForm): Promise<BatchJob> {
  return put<BatchJob>(`/batch/jobs/${id}`, data);
}

export function deleteJob(id: number): Promise<void> {
  return del<void>(`/batch/jobs/${id}`);
}

/** 提交作业（后端经 Spark REST /v1/submissions/create） */
export function submitJob(id: number): Promise<JobActionResult> {
  return post<JobActionResult>(`/batch/jobs/${id}/submit`);
}

/** 停止作业（/v1/submissions/kill） */
export function stopJob(id: number): Promise<JobActionResult> {
  return post<JobActionResult>(`/batch/jobs/${id}/stop`);
}

/** 运行时状态（/v1/submissions/status） */
export function getJobStatus(id: number): Promise<JobStatusInfo> {
  return get<JobStatusInfo>(`/batch/jobs/${id}/status`);
}

/** 作业日志 */
export function getJobLogs(id: number): Promise<JobLog[]> {
  return get<JobLog[]>(`/batch/jobs/${id}/logs`);
}