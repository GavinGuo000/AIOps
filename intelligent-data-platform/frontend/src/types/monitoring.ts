/**
 * 系统监控域类型
 * 依据 backend/platform-web-api DashboardService.overview() 真实返回结构：
 * { system, dataEngineering, services: { mlApi, aiApi, flink, doris, kafka } }
 * 注意：与 types/dashboard.ts 中 frontend-core 预设的分组结构不一致（骨架缺陷，已报告），
 * 监控页按后端真实结构对接。
 */

/** 系统管理真实统计 */
export interface OverviewSystemStats {
  userCount: number;
  roleCount: number;
}

/** 数据工程真实统计（de_* 表 COUNT） */
export interface OverviewDataEngineeringStats {
  datasourceCount: number;
  dataTaskCount: number;
  kafkaTopicCount: number;
  flinkJobCount: number;
  runningFlinkJobCount: number;
  icebergCatalogCount: number;
  icebergTableCount: number;
  sparkJobCount: number;
  qualityRuleCount: number;
}

/** 单个外部服务探测结果（probeHttp/probeKafka） */
export interface ServiceProbe {
  /** 探测地址 */
  url?: string;
  connected: boolean;
  /** 不可达原因 */
  error?: string;
  /** Kafka 集群 ID（probeKafka 成功时） */
  clusterId?: string;
}

/** GET /dashboard/overview 真实响应 data */
export interface DashboardOverviewActual {
  system: OverviewSystemStats;
  dataEngineering: OverviewDataEngineeringStats;
  /** 键：mlApi / aiApi / flink / doris / kafka */
  services: Record<string, ServiceProbe>;
}

/** 监控页服务健康矩阵行（聚合 overview 探测 + 代理端点探测） */
export interface ServiceHealthRow {
  /** 服务标识 */
  key: string;
  /** 展示名 */
  label: string;
  /** 连通状态；null 表示未探测（无代理通道，仅外链） */
  connected: boolean | null;
  /** 状态说明 / 错误原因 */
  detail?: string;
  /** 探测来源：overview / proxy / none */
  source: 'overview' | 'proxy' | 'none';
}