/**
 * 任务调度域类型（契约 §9：/scheduler/tasks CRUD、POST /{id}/trigger、GET /scheduler/status）
 * Java platform-scheduler 为 DolphinScheduler REST 客户端代理，响应 camelCase。
 * 注意：后端调度模块尚未落地控制器，字段按契约与 DS 语义约定，联调时以后端 DTO 为准。
 */

/** 调度任务（DS 工作流/任务在本平台的映射） */
export interface SchedulerTask {
  id: number;
  name: string;
  /** 任务类型：FLINK / SPARK / INGESTION / SHELL 等 */
  taskType?: string;
  /** 关联的平台作业 ID（如 streaming/batch/ingestion 任务） */
  targetId?: number | null;
  /** Cron 表达式 */
  cron?: string | null;
  /** 启用状态：1 启用 0 停用 */
  status?: number;
  description?: string | null;
  /** DS 侧流程定义编码 */
  processDefinitionCode?: string | null;
  createTime?: string;
  updateTime?: string;
}

/** 调度任务创建/更新请求 */
export interface SchedulerTaskPayload {
  name: string;
  taskType?: string;
  targetId?: number | null;
  cron?: string | null;
  status?: number;
  description?: string;
}

/** 调度任务查询条件 */
export interface SchedulerTaskQuery {
  name?: string;
  taskType?: string;
  status?: number;
}

/** DS 连接状态（GET /scheduler/status；未配置 DOLPHINSCHEDULER_BASE_URL 时 connected=false） */
export interface SchedulerStatus {
  connected: boolean;
  /** DS 服务地址（脱敏展示） */
  baseUrl?: string | null;
  /** DS 版本 */
  version?: string | null;
  /** 附加说明（未配置/不可达原因） */
  message?: string | null;
}