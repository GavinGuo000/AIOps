/**
 * Flink 实时计算 API（契约 §9 streaming）
 * jobs CRUD + submit/stop/status/logs + flink/overview
 */
import { get, post, put, del } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type {
  FlinkClusterOverview,
  JobActionResult,
  JobLog,
  JobStatusInfo,
  StreamingJob,
} from '@/types/datasource';
import type { StreamingJobForm, StreamingJobQuery } from '@/types/streaming';

export function listJobs(params: PageParams<StreamingJobQuery>): Promise<PageResult<StreamingJob>> {
  return get<PageResult<StreamingJob>>('/streaming/jobs', params as Record<string, unknown>);
}

export function getJob(id: number): Promise<StreamingJob> {
  return get<StreamingJob>(`/streaming/jobs/${id}`);
}

export function createJob(data: StreamingJobForm): Promise<StreamingJob> {
  return post<StreamingJob>('/streaming/jobs', data);
}

export function updateJob(id: number, data: StreamingJobForm): Promise<StreamingJob> {
  return put<StreamingJob>(`/streaming/jobs/${id}`, data);
}

export function deleteJob(id: number): Promise<void> {
  return del<void>(`/streaming/jobs/${id}`);
}

/** 提交作业（后端经 Flink REST /jars/upload + /jars/{id}/run） */
export function submitJob(id: number): Promise<JobActionResult> {
  return post<JobActionResult>(`/streaming/jobs/${id}/submit`);
}

/** 停止作业 */
export function stopJob(id: number): Promise<JobActionResult> {
  return post<JobActionResult>(`/streaming/jobs/${id}/stop`);
}

/** 运行时状态 */
export function getJobStatus(id: number): Promise<JobStatusInfo> {
  return get<JobStatusInfo>(`/streaming/jobs/${id}/status`);
}

/** 作业日志/异常信息 */
export function getJobLogs(id: number): Promise<JobLog[]> {
  return get<JobLog[]>(`/streaming/jobs/${id}/logs`);
}

/** Flink 集群概览（未连接时 connected=false） */
export function getFlinkOverview(): Promise<FlinkClusterOverview> {
  return get<FlinkClusterOverview>('/streaming/flink/overview');
}