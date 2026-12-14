/**
 * 统一状态标签：将后端状态枚举映射为中文 + 语义色
 * 未知状态原样展示（灰色），保证不吞信息
 */
import { Tag } from 'antd';

/** 状态 → [中文文案, antd 颜色] */
const STATUS_MAP: Record<string, [string, string]> = {
  // 通用启用/连接
  ENABLED: ['启用', 'green'],
  DISABLED: ['禁用', 'red'],
  CONNECTED: ['已连接', 'green'],
  DISCONNECTED: ['未连接', 'red'],
  UNKNOWN: ['未知', 'default'],
  ONLINE: ['在线', 'green'],
  OFFLINE: ['离线', 'red'],
  UP: ['正常', 'green'],
  DOWN: ['异常', 'red'],
  // 任务/作业状态机
  PENDING: ['等待中', 'default'],
  RUNNING: ['运行中', 'processing'],
  SUCCESS: ['成功', 'green'],
  FAILED: ['失败', 'red'],
  STOPPED: ['已停止', 'orange'],
  SUBMITTED: ['已提交', 'blue'],
  FINISHED: ['已完成', 'cyan'],
  CANCELED: ['已取消', 'default'],
  // 文档索引状态
  PARSING: ['解析中', 'processing'],
  EMBEDDING: ['向量化中', 'processing'],
  INDEXED: ['已索引', 'green'],
  // 日志/告警级别
  ERROR: ['错误', 'red'],
  WARN: ['告警', 'orange'],
  INFO: ['信息', 'blue'],
  NORMAL: ['正常', 'green'],
  ABNORMAL: ['异常', 'red'],
  // MLflow 模型阶段
  None: ['未分级', 'default'],
  Staging: ['预发', 'blue'],
  Production: ['生产', 'green'],
  Archived: ['归档', 'default'],
};

export interface StatusTagProps {
  status?: string | number | null;
  /** 自定义映射（覆盖默认），如 { 1: ['启用','green'] } */
  map?: Record<string, [string, string]>;
}

export default function StatusTag({ status, map }: StatusTagProps) {
  if (status === undefined || status === null || status === '') {
    return <Tag>-</Tag>;
  }
  const key = String(status);
  const merged = { ...STATUS_MAP, ...map };
  const hit = merged[key];
  if (hit) {
    return <Tag color={hit[1]}>{hit[0]}</Tag>;
  }
  // 未知状态原样展示
  return <Tag>{key}</Tag>;
}
