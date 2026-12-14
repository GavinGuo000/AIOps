/**
 * Agent 域 API（契约 §9：/ai/agents**，Java 代理透传 ai-api，响应 snake_case）
 * 四类 LangGraph Agent：data / sql / knowledge / report。
 * 运行采用 thread_id 会话隔离；高风险工具暂停等待人工确认（waiting_confirm）。
 */
import { get, post, put, del } from './client';
import type {
  AiAgentConfirmPayload,
  AiAgentRow,
  AiAgentRunPayload,
  AiAgentRunStateResult,
  AiAgentStatePayload,
  AiAgentToolsResult,
} from '@/types/ai';

/** Agent 列表（非分页，ai_agent 全量） */
export function listAgents(): Promise<AiAgentRow[]> {
  return get('/ai/agents');
}

/** Agent 详情（按编码 code） */
export function getAgent(code: string): Promise<AiAgentRow> {
  return get(`/ai/agents/${code}`);
}

/** 运行 Agent（thread_id 缺省自动生成；返回状态载荷） */
export function runAgent(code: string, payload: AiAgentRunPayload): Promise<AiAgentStatePayload> {
  return post(`/ai/agents/${code}/run`, payload);
}

/** 人工确认（同意/拒绝 + 反馈；归属校验） */
export function confirmAgent(code: string, payload: AiAgentConfirmPayload): Promise<AiAgentStatePayload> {
  return post(`/ai/agents/${code}/confirm`, payload);
}

/** 工具白名单（风险级别/确认标记/权限编码） */
export function listAgentTools(code: string): Promise<AiAgentToolsResult> {
  return get(`/ai/agents/${code}/tools`);
}

/** 检查点状态查询（agent_code 可选；next 含 human_confirm 表示待确认） */
export function getAgentRunState(threadId: string, agentCode?: string): Promise<AiAgentRunStateResult> {
  return get(`/ai/agents/runs/${threadId}/state`, agentCode ? { agent_code: agentCode } : undefined);
}

/**
 * 保存工作流为 Agent 配置（PUT /ai/agents/{code}，ai-api 已支持 CRUD）。
 * 载荷约定：workflow.nodes / workflow.edges（reactflow 序列化结构）。
 */
export function saveAgentWorkflow(
  code: string,
  payload: { workflow: { nodes: unknown[]; edges: unknown[] }; tool_whitelist?: string[]; system_prompt?: string },
): Promise<AiAgentRow> {
  return put(`/ai/agents/${code}`, payload);
}

/** 创建自定义 Agent（POST /ai/agents，权限 ai:agent:create） */
export function createAgent(payload: {
  code: string; name: string; description?: string;
  workflow?: { nodes: unknown[]; edges: unknown[] };
  tool_whitelist?: string[]; system_prompt?: string;
}): Promise<AiAgentRow> {
  return post('/ai/agents', payload);
}

/** 删除自定义 Agent（内置 data/sql/knowledge/report 不可删） */
export function deleteAgent(code: string): Promise<{ code: string; deleted: boolean }> {
  return del(`/ai/agents/${code}`);
}