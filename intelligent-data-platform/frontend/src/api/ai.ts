/**
 * 人工智能域 API（契约 §9：/ai/** 由 Java 代理透传 ai-api，响应 snake_case）
 * 覆盖：LLM 配置 / Embedding / RAG / 智能问数 / 会话 / Prompt / 执行日志。
 * 知识库与文档见 api/knowledge.ts；Agent 见 api/agent.ts。
 */
import { del, get, post, put } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type {
  AiAskDataMetadata,
  AiAskDataPayload,
  AiAskDataResult,
  AiChatMessageIn,
  AiChatMessageRow,
  AiChatSessionCreatePayload,
  AiChatSessionRow,
  AiEmbedResult,
  AiEmbeddingConfigCreatePayload,
  AiEmbeddingConfigRow,
  AiEmbeddingConfigUpdatePayload,
  AiExecutionLogRow,
  AiModelChatResult,
  AiModelConfigCreatePayload,
  AiModelConfigRow,
  AiModelConfigUpdatePayload,
  AiModelTestResult,
  AiPromptCreatePayload,
  AiPromptRow,
  AiPromptTemplate,
  AiPromptUpdatePayload,
  AiRagQueryPayload,
  AiRagQueryResult,
  AiSendMessageResult,
  AiValidateResult,
} from '@/types/ai';

/* ---------------- LLM 模型配置 ---------------- */

/** 模型配置分页列表（keyword 模糊搜索名称/模型名） */
export function listAiModels(params: PageParams<{ keyword?: string }>): Promise<PageResult<AiModelConfigRow>> {
  return get('/ai/models', params);
}

/** 模型配置详情 */
export function getAiModel(id: number): Promise<AiModelConfigRow> {
  return get(`/ai/models/${id}`);
}

/** 创建模型配置（密钥只提交环境变量名 api_key_env） */
export function createAiModel(payload: AiModelConfigCreatePayload): Promise<AiModelConfigRow> {
  return post('/ai/models', payload);
}

/** 更新模型配置 */
export function updateAiModel(id: number, payload: AiModelConfigUpdatePayload): Promise<AiModelConfigRow> {
  return put(`/ai/models/${id}`, payload);
}

/** 删除模型配置（逻辑删除） */
export function deleteAiModel(id: number): Promise<void> {
  return del(`/ai/models/${id}`);
}

/** 连通性测试（不可达 50300） */
export function testAiModel(id: number): Promise<AiModelTestResult> {
  return post(`/ai/models/${id}/test`);
}

/** 模型直连对话（调试抽屉） */
export function chatAiModel(
  id: number,
  payload: { messages: AiChatMessageIn[]; temperature?: number; max_tokens?: number },
): Promise<AiModelChatResult> {
  return post(`/ai/models/${id}/chat`, payload);
}

/* ---------------- Embedding ---------------- */

/** Embedding 配置分页列表 */
export function listEmbeddingConfigs(params: PageParams<{ keyword?: string }>): Promise<PageResult<AiEmbeddingConfigRow>> {
  return get('/ai/embedding/configs', params);
}

/** Embedding 配置详情 */
export function getEmbeddingConfig(id: number): Promise<AiEmbeddingConfigRow> {
  return get(`/ai/embedding/configs/${id}`);
}

/** 创建 Embedding 配置（dim 须与向量列一致，默认 768） */
export function createEmbeddingConfig(payload: AiEmbeddingConfigCreatePayload): Promise<AiEmbeddingConfigRow> {
  return post('/ai/embedding/configs', payload);
}

/** 更新 Embedding 配置 */
export function updateEmbeddingConfig(id: number, payload: AiEmbeddingConfigUpdatePayload): Promise<AiEmbeddingConfigRow> {
  return put(`/ai/embedding/configs/${id}`, payload);
}

/** 删除 Embedding 配置 */
export function deleteEmbeddingConfig(id: number): Promise<void> {
  return del(`/ai/embedding/configs/${id}`);
}

/** 批量文本向量化（单条测试传 1 个元素） */
export function embedTexts(payload: { texts: string[]; config_id?: number | null }): Promise<AiEmbedResult> {
  return post('/ai/embedding/embed', payload);
}

/** 向量维度校验 */
export function validateVector(payload: { vector: number[]; config_id?: number | null }): Promise<AiValidateResult> {
  return post('/ai/embedding/validate', payload);
}

/* ---------------- RAG ---------------- */

/** RAG 查询（改写→混合检索→重排→生成，返回答案/引用/各阶段耗时） */
export function ragQuery(payload: AiRagQueryPayload): Promise<AiRagQueryResult> {
  return post('/ai/rag/query', payload);
}

/* ---------------- 智能问数 ---------------- */

/** 智能问数（NL2SQL→安全校验→只读执行→脱敏→分析→ECharts option） */
export function askData(payload: AiAskDataPayload): Promise<AiAskDataResult> {
  return post('/ai/ask-data', payload);
}

/** Doris 表结构元数据（选表/展示） */
export function askDataMetadata(params: { database?: string; tables?: string[] }): Promise<AiAskDataMetadata> {
  return get('/ai/ask-data/metadata', params);
}

/** 问数历史（ai_execution_log scene=ask_data；非 admin 仅本人） */
export function askDataHistory(params: PageParams<Record<string, never>>): Promise<PageResult<AiExecutionLogRow>> {
  return get('/ai/ask-data/history', params);
}

/* ---------------- 多轮会话 ---------------- */

/** 会话分页列表（仅本人） */
export function listChatSessions(params: PageParams<Record<string, never>>): Promise<PageResult<AiChatSessionRow>> {
  return get('/ai/chat/sessions', params);
}

/** 创建会话（可绑定 Agent/知识库/模型） */
export function createChatSession(payload: AiChatSessionCreatePayload): Promise<AiChatSessionRow> {
  return post('/ai/chat/sessions', payload);
}

/** 会话详情 */
export function getChatSession(id: number): Promise<AiChatSessionRow> {
  return get(`/ai/chat/sessions/${id}`);
}

/** 更新会话标题 */
export function updateChatSession(id: number, payload: { title: string }): Promise<AiChatSessionRow> {
  return put(`/ai/chat/sessions/${id}`, payload);
}

/** 删除会话（级联逻辑删除消息） */
export function deleteChatSession(id: number): Promise<void> {
  return del(`/ai/chat/sessions/${id}`);
}

/** 消息分页列表（按 id 升序） */
export function listChatMessages(sessionId: number, params: { page?: number; size?: number }): Promise<PageResult<AiChatMessageRow>> {
  return get(`/ai/chat/sessions/${sessionId}/messages`, params);
}

/** 发送消息（服务端生成 assistant 回复：Agent→RAG→直连三分支） */
export function sendChatMessage(sessionId: number, payload: { content: string }): Promise<AiSendMessageResult> {
  return post(`/ai/chat/sessions/${sessionId}/messages`, payload);
}

/** 消息反馈（1 赞 / -1 踩） */
export function feedbackMessage(messageId: number, payload: { score: 1 | -1; comment?: string }): Promise<{ message_id: number; score: number; comment: string }> {
  return post(`/ai/chat/messages/${messageId}/feedback`, payload);
}

/* ---------------- Prompt 模板 ---------------- */

/** 模板分页列表（scene 过滤） */
export function listPrompts(params: PageParams<{ scene?: string }>): Promise<PageResult<AiPromptRow>> {
  return get('/ai/prompts', params);
}

/** 内置模板列表（含数据库覆盖标记 source） */
export function listPromptTemplates(): Promise<AiPromptTemplate[]> {
  return get('/ai/prompts/templates');
}

/** 模板详情 */
export function getPrompt(id: number): Promise<AiPromptRow> {
  return get(`/ai/prompts/${id}`);
}

/** 创建模板（variables 缺省从 content 占位符解析） */
export function createPrompt(payload: AiPromptCreatePayload): Promise<AiPromptRow> {
  return post('/ai/prompts', payload);
}

/** 更新模板（content 变更自动升版） */
export function updatePrompt(id: number, payload: AiPromptUpdatePayload): Promise<AiPromptRow> {
  return put(`/ai/prompts/${id}`, payload);
}

/** 删除模板 */
export function deletePrompt(id: number): Promise<void> {
  return del(`/ai/prompts/${id}`);
}

/* ---------------- 执行日志 ---------------- */

/** 执行日志分页（scene/status/trace_id/agent_code 过滤；非 admin 仅本人） */
export function listAiLogs(
  params: PageParams<{ scene?: string; status?: string; trace_id?: string; agent_code?: string }>,
): Promise<PageResult<AiExecutionLogRow>> {
  return get('/ai/logs', params);
}

/** 日志详情（归属校验） */
export function getAiLog(id: number): Promise<AiExecutionLogRow> {
  return get(`/ai/logs/${id}`);
}