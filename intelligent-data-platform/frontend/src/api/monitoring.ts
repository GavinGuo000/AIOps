/**
 * 系统监控 API
 * - 主数据源：GET /dashboard/overview（后端真实统计 + ml-api/ai-api/flink/doris/kafka 连通探测）
 * - 补充探测（经 Java 代理的真实业务端点，成功即连通）：
 *   model-serving → GET /ml/inference/cache；DolphinScheduler → GET /scheduler/status
 * - Prometheus/Grafana/Loki/Spark/MLflow 无后端代理通道，仅提供外链卡片（不伪造状态）
 */
import { get } from './client';
import type { MlCacheInfo } from '@/types/ml';
import type { DashboardOverviewActual } from '@/types/monitoring';
import type { SchedulerStatus } from '@/types/scheduler';

/** 总览（后端 DashboardService 真实结构：system/dataEngineering/services） */
export function getOverviewActual(): Promise<DashboardOverviewActual> {
  return get('/dashboard/overview');
}

/** model-serving 连通探测：缓存统计端点（经 /ml/inference** 代理） */
export function probeModelServing(): Promise<MlCacheInfo> {
  return get('/ml/inference/cache');
}

/** DolphinScheduler 连接状态（未配置时 connected:false，HTTP 200） */
export function probeScheduler(): Promise<SchedulerStatus> {
  return get('/scheduler/status');
}

/** 外链地址构造：按契约 §3 宿主机端口映射，使用当前访问主机名 */
export function externalUrl(port: number, path = ''): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  const protocol = typeof window !== 'undefined' ? window.location.protocol : 'http:';
  return `${protocol}//${host}:${port}${path}`;
}