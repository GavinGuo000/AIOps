/**
 * 首页 Dashboard 类型（规范 8.2 四组指标；契约 §8：外部服务不可达时 connected=false，禁止假数据）
 */

/** 单个外部服务运行状态 */
export interface ServiceStatus {
  /** 服务标识，如 postgres/redis/kafka/flink-jobmanager */
  name: string;
  /** 展示名，如 PostgreSQL */
  label?: string;
  connected: boolean;
  /** 附加状态，如 UP/DOWN */
  status?: string;
  detail?: string;
}

/** Flink 作业状态统计 */
export interface FlinkOverview {
  connected: boolean;
  jobCount: number;
  runningCount: number;
  failedCount: number;
  finishedCount: number;
}

/** 数据工程组指标 */
export interface DataEngineeringOverview {
  /** 数据工程域整体是否可用（后端聚合成功即 true，单项服务看各自 connected） */
  connected: boolean;
  datasourceCount: number;
  kafka: { connected: boolean; topicCount: number };
  flink: FlinkOverview;
  iceberg: { connected: boolean; tableCount: number };
  spark: { connected: boolean; jobCount: number };
  doris: { connected: boolean; queryCount: number };
}

/** 机器学习组指标 */
export interface MlOverview {
  connected: boolean;
  datasetCount: number;
  modelCount: number;
  trainingTaskCount: number;
  deploymentCount: number;
  inferenceCount: number;
}

/** 人工智能组指标 */
export interface AiOverview {
  connected: boolean;
  llmCallCount: number;
  tokenUsage: number;
  knowledgeBaseCount: number;
  agentCount: number;
  ragRequestCount: number;
}

/** 基础设施组指标（CPU/内存/磁盘为百分比 0-100） */
export interface InfrastructureOverview {
  connected: boolean;
  cpuUsage: number;
  memoryUsage: number;
  diskUsage: number;
  services: ServiceStatus[];
}

/** 近 7 日趋势（后端可选提供；缺省时前端不渲染趋势图） */
export interface DashboardTrend {
  dates: string[];
  dorisQueryCount: number[];
  inferenceCount: number[];
  ragRequestCount: number[];
}

/** GET /api/v1/dashboard/overview 响应 data */
export interface DashboardOverview {
  dataEngineering: DataEngineeringOverview;
  ml: MlOverview;
  ai: AiOverview;
  infrastructure: InfrastructureOverview;
  trend?: DashboardTrend | null;
}
