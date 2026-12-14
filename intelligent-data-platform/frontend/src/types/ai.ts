/**
 * 人工智能域核心类型（契约 §9 ai/**、§10 ai-api；规范 9.4 ai_* 表）
 * 覆盖模型管理/Embedding/知识库/文档/RAG/Agent/工作流/智能问数/智能问答/Prompt/日志。
 * 供 frontend-ml-ai 代理扩展对应页面与 API 时复用。
 */

/** LLM 供应商（契约 §10：ollama | openai_compatible） */
export type LlmProvider = 'ollama' | 'openai_compatible';

/** 模型配置（ai_model_config） */
export interface AiModelConfig {
  id: number;
  name: string;
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  /** API Key 仅写入，回显脱敏 */
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  /** 连通状态：CONNECTED / DISCONNECTED / UNKNOWN */
  status?: string;
  isDefault?: boolean;
  createTime?: string;
  updateTime?: string;
}

/** Embedding 配置（ai_embedding_config） */
export interface AiEmbeddingConfig {
  id: number;
  provider: 'ollama' | 'openai_compatible' | 'local';
  model: string;
  dim: number;
  status?: string;
  createTime?: string;
}

/** Embedding 结果 */
export interface EmbeddingResult {
  vector: number[];
  dim: number;
  model?: string;
  costMs?: number;
}

/** 知识库（ai_knowledge_base） */
export interface AiKnowledgeBase {
  id: number;
  name: string;
  description?: string;
  embeddingModel?: string;
  /** 向量存储：pgvector（默认）| milvus */
  vectorStore?: 'pgvector' | 'milvus';
  documentCount?: number;
  chunkCount?: number;
  status?: string;
  createTime?: string;
  updateTime?: string;
}

/** 文档索引状态机 */
export type DocumentIndexStatus = 'PENDING' | 'PARSING' | 'EMBEDDING' | 'INDEXED' | 'FAILED';

/** 知识库文档（ai_document） */
export interface AiDocument {
  id: number;
  knowledgeBaseId: number;
  knowledgeBaseName?: string;
  name: string;
  /** PDF / DOCX / TXT / MD */
  fileType?: string;
  size?: number;
  chunkCount?: number;
  indexStatus: DocumentIndexStatus;
  errorMsg?: string;
  createTime?: string;
  updateTime?: string;
}

/** 文档切片（ai_document_chunk） */
export interface AiDocumentChunk {
  id: number;
  documentId: number;
  content: string;
  chunkIndex?: number;
  tokenCount?: number;
}

/** RAG 检索请求（Query Rewrite→混合检索→Rerank→LLM） */
export interface RagQueryRequest {
  knowledgeBaseId: number;
  query: string;
  topK?: number;
  /** 是否启用查询改写 / 重排序 */
  rewrite?: boolean;
  rerank?: boolean;
}

/** RAG 引用 */
export interface RagCitation {
  documentId: number;
  documentName?: string;
  chunkId?: number;
  score?: number;
  content?: string;
}

/** RAG 查询结果 */
export interface RagQueryResult {
  answer: string;
  citations: RagCitation[];
  rewrittenQuery?: string;
  costMs?: number;
}

/** Agent 类型（契约 §10：Data/SQL/Knowledge/Report 四个 LangGraph Agent） */
export type AiAgentType = 'DATA' | 'SQL' | 'KNOWLEDGE' | 'REPORT';

/** Agent（ai_agent） */
export interface AiAgent {
  id: number;
  name: string;
  type: AiAgentType;
  description?: string;
  /** 工具白名单（ai_agent_tool） */
  tools?: string[];
  status?: string;
  createTime?: string;
  updateTime?: string;
}

/** 工作流节点（reactflow 兼容） */
export interface WorkflowNode {
  id: string;
  type?: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

/** 工作流边（reactflow 兼容） */
export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  data?: Record<string, unknown>;
}

/** Agent 工作流定义 */
export interface AgentWorkflow {
  id?: number;
  agentId: number;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  updateTime?: string;
}

/** 智能问数请求 */
export interface AskDataRequest {
  question: string;
  database?: string;
}

/** 智能问数结果（SQL + 表格 + 分析 + ECharts option） */
export interface AskDataResult {
  sql: string;
  columns: string[];
  rows: unknown[][];
  analysis?: string;
  /** LLM 生成的 ECharts option（JSON），前端直接渲染 */
  echartsOption?: Record<string, unknown> | null;
  costMs?: number;
}

/** 会话（ai_chat_session） */
export interface AiChatSession {
  id: number;
  title: string;
  modelId?: number;
  createTime?: string;
  updateTime?: string;
}

/** 消息（ai_chat_message） */
export interface AiChatMessage {
  id: number;
  sessionId: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  citations?: RagCitation[];
  tokens?: number;
  createTime?: string;
}

/** Prompt 模板（ai_prompt） */
export interface AiPrompt {
  id: number;
  name: string;
  /** 应用场景：RAG / ASK_DATA / CHAT / AGENT 等 */
  scene?: string;
  content: string;
  /** 模板变量列表 */
  variables?: string[];
  version?: string;
  status?: string;
  createTime?: string;
  updateTime?: string;
}

/** AI 执行日志（ai_execution_log，Langfuse 未配置时的本地降级记录） */
export interface AiExecutionLog {
  id: number;
  /** RAG / AGENT / ASK_DATA / CHAT / LLM */
  type: string;
  model?: string;
  username?: string;
  tokens?: number;
  costMs?: number;
  status?: string;
  traceId?: string;
  errorMsg?: string;
  createTime?: string;
}

/* ==================================================================
 * 以下为 ai-api 真实响应类型（snake_case，ORM 列名直出，见 README 偏差 8）
 * 依据 services/ai-api/app/models/ai.py 与 schemas/*.py 逐字段对齐。
 * 上方旧接口保留兼容，新页面一律使用本节类型。
 * 注意：RAG citations 内部键为 camelCase（ai-platform build_citations）。
 * ================================================================== */

/** 公共审计字段（snake_case） */
export interface AiAuditFields {
  create_time?: string;
  update_time?: string;
  create_by?: string;
  update_by?: string;
}

/** LLM 模型配置行（ai_model_config；密钥只存环境变量名 api_key_env） */
export interface AiModelConfigRow extends AiAuditFields {
  id: number;
  name: string;
  provider: 'ollama' | 'openai_compatible';
  model_name: string;
  base_url: string;
  api_key_env: string;
  temperature: number;
  max_tokens: number;
  timeout_seconds: number;
  enabled: number;
  is_default: number;
  remark: string;
}

/** 模型配置创建请求（ModelConfigCreate） */
export interface AiModelConfigCreatePayload {
  name: string;
  provider: 'ollama' | 'openai_compatible';
  model_name: string;
  base_url?: string;
  api_key_env?: string;
  temperature?: number;
  max_tokens?: number;
  timeout_seconds?: number;
  enabled?: number;
  is_default?: number;
  remark?: string;
}

/** 模型配置更新请求（ModelConfigUpdate，全部可选） */
export type AiModelConfigUpdatePayload = Partial<AiModelConfigCreatePayload>;

/** 连通测试响应（model_service.test_model） */
export interface AiModelTestResult {
  healthy: boolean;
  provider: string;
  model: string;
  latency_ms: number;
}

/** 直连对话响应（model_service.chat） */
export interface AiModelChatResult {
  content: string;
  model: string;
  provider: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  latency_ms: number;
  finish_reason?: string;
}

/** 对话消息入参（ChatMessageIn） */
export interface AiChatMessageIn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Embedding 配置行（ai_embedding_config） */
export interface AiEmbeddingConfigRow extends AiAuditFields {
  id: number;
  name: string;
  provider: 'ollama' | 'openai_compatible' | 'local';
  model_name: string;
  dim: number;
  version: string;
  base_url: string;
  api_key_env: string;
  batch_size: number;
  enabled: number;
  is_default: number;
  remark: string;
}

/** Embedding 配置创建请求（EmbeddingConfigCreate） */
export interface AiEmbeddingConfigCreatePayload {
  name: string;
  provider: 'ollama' | 'openai_compatible' | 'local';
  model_name: string;
  dim?: number;
  version?: string;
  base_url?: string;
  api_key_env?: string;
  batch_size?: number;
  enabled?: number;
  is_default?: number;
  remark?: string;
}

/** Embedding 配置更新请求 */
export type AiEmbeddingConfigUpdatePayload = Partial<AiEmbeddingConfigCreatePayload>;

/** 批量向量化响应（embedding_service.embed） */
export interface AiEmbedResult {
  vectors: number[][];
  model: string;
  provider: string;
  version: string;
  dim: number;
  count: number;
  latency_ms: number;
}

/** 维度校验响应（embedding_service.validate_vector） */
export interface AiValidateResult {
  valid: boolean;
  expected_dim: number;
  actual_dim: number;
  model: string;
}

/** 知识库行（ai_knowledge_base） */
export interface AiKnowledgeBaseRow extends AiAuditFields {
  id: number;
  name: string;
  code: string;
  description: string;
  embedding_config_id?: number | null;
  chunk_size: number;
  chunk_overlap: number;
  doc_count: number;
  /** active / disabled */
  status: string;
}

/** 知识库创建请求（KnowledgeBaseCreate） */
export interface AiKnowledgeBaseCreatePayload {
  name: string;
  code: string;
  description?: string;
  embedding_config_id?: number | null;
  chunk_size?: number;
  chunk_overlap?: number;
}

/** 知识库更新请求（KnowledgeBaseUpdate） */
export interface AiKnowledgeBaseUpdatePayload {
  name?: string;
  description?: string;
  embedding_config_id?: number | null;
  chunk_size?: number;
  chunk_overlap?: number;
  status?: 'active' | 'disabled';
}

/** 文档行（ai_document；状态机 UPLOADED→PARSING→CHUNKING→EMBEDDING→INDEXED/FAILED） */
export interface AiDocumentRow extends AiAuditFields {
  id: number;
  kb_id: number;
  name: string;
  file_type: string;
  file_path: string;
  file_size: number;
  content_hash: string;
  chunk_count: number;
  status: string;
  error_msg: string;
}

/** 文档切片行（ai_document_chunk.to_dict()，不含向量；metadata 为列名直出） */
export interface AiDocumentChunkRow extends AiAuditFields {
  id: number;
  kb_id: number;
  document_id: number;
  chunk_index: number;
  content: string;
  token_count: number;
  metadata: Record<string, unknown>;
}

/** 索引状态响应（knowledge_service.document_status） */
export interface AiDocumentStatus {
  id: number;
  status: string;
  error_msg: string;
  chunk_count: number;
  update_time?: string | null;
}

/** RAG 查询请求（RagQueryRequest，snake_case） */
export interface AiRagQueryPayload {
  kb_id: number;
  question: string;
  top_k?: number;
  score_threshold?: number | null;
  document_ids?: number[] | null;
  history?: AiChatMessageIn[];
  rewrite?: boolean;
  rerank?: boolean;
  max_context_chars?: number;
  model_config_id?: number | null;
  embedding_config_id?: number | null;
}

/** RAG 引用（build_citations：内部键 camelCase） */
export interface AiRagCitation {
  index: number;
  chunkId: number | string;
  documentId?: number | null;
  documentName?: string;
  chunkIndex?: number | null;
  score: number;
  snippet: string;
}

/** RAG 查询响应（rag_service.query） */
export interface AiRagQueryResult {
  answer: string;
  rewritten_query?: string;
  citations: AiRagCitation[];
  hits: { id: number | string; score: number; content: string; metadata: Record<string, unknown> }[];
  /** rewrite_ms/embedding_ms/vector_search_ms/keyword_search_ms/fusion_ms/rerank_ms/context_ms/prompt_ms/llm_ms/total_ms */
  timings: Record<string, number>;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  model: string;
}

/** Agent 行（ai_agent；code：data/sql/knowledge/report） */
export interface AiAgentRow extends AiAuditFields {
  id: number;
  name: string;
  code: string;
  description: string;
  model_config_id?: number | null;
  system_prompt: string;
  tool_whitelist: string[];
  max_steps: number;
  require_confirmation: number;
  enabled: number;
}

/** Agent 运行请求（AgentRunRequest） */
export interface AiAgentRunPayload {
  question: string;
  thread_id?: string | null;
  kb_id?: number | null;
  database?: string;
  sql?: string | null;
  extra_state?: Record<string, unknown>;
}

/** Agent 人工确认请求（AgentConfirmRequest） */
export interface AiAgentConfirmPayload {
  thread_id: string;
  approved: boolean;
  feedback?: string;
}

/** 工具白名单项（tools/registry.list_tools） */
export interface AiAgentToolSpec {
  name: string;
  description: string;
  permission_code: string;
  risk_level: string;
  requires_confirmation: boolean | number;
}

/** 工具白名单响应（agent_service.list_tools） */
export interface AiAgentToolsResult {
  agent_code: string;
  whitelist: string[];
  tools: AiAgentToolSpec[];
}

/** 运行状态载荷（_state_payload；status：running/waiting_confirm/success/failed/cancelled） */
export interface AiAgentStatePayload {
  status?: string;
  answer?: string;
  report?: string;
  citations?: AiRagCitation[];
  rows?: unknown[][];
  columns?: string[];
  echarts?: Record<string, unknown>;
  sql?: string;
  analysis?: string;
  timings?: Record<string, number>;
  thread_id?: string;
  error?: string;
  validation_error?: string;
  user_id?: string;
  tool_calls?: { tool: string; args: Record<string, unknown>; ok: boolean; error: string; latency_ms: number }[];
}

/** 检查点状态响应（get_run_state） */
export interface AiAgentRunStateResult {
  agent_code: string;
  thread_id: string;
  values: AiAgentStatePayload;
  next: string[];
}

/** 智能问数请求（AskDataRequestSchema） */
export interface AiAskDataPayload {
  question: string;
  database?: string;
  tables?: string[] | null;
  max_rows?: number;
  timeout_seconds?: number;
  model_config_id?: number | null;
  sensitive_columns?: Record<string, string> | null;
}

/** 智能问数响应（AskDataResult asdict，snake_case；echarts_option 直接渲染） */
export interface AiAskDataResult {
  status: string;
  question: string;
  sql: string;
  columns: string[];
  rows: unknown[][];
  row_count: number;
  analysis: string;
  echarts_option: Record<string, unknown>;
  masked_columns: string[];
  error_msg: string;
  timings: Record<string, number>;
  total_tokens: number;
}

/** Doris 元数据响应（ask_data_service.metadata） */
export interface AiAskDataMetadata {
  database: string;
  tables: { table: string; columns: { column: string; type: string; comment: string }[] }[];
}

/** 会话行（ai_chat_session） */
export interface AiChatSessionRow extends AiAuditFields {
  id: number;
  user_id: string;
  title: string;
  agent_code: string;
  kb_id?: number | null;
  model_config_id?: number | null;
  message_count: number;
}

/** 会话创建请求（SessionCreate） */
export interface AiChatSessionCreatePayload {
  title?: string;
  agent_code?: string;
  kb_id?: number | null;
  model_config_id?: number | null;
}

/** 消息行（ai_chat_message） */
export interface AiChatMessageRow extends AiAuditFields {
  id: number;
  session_id: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  citations: AiRagCitation[];
  tokens: number;
  latency_ms: number;
  trace_id: string;
}

/** 发送消息响应（chat_service.send_message） */
export interface AiSendMessageResult {
  user_message: AiChatMessageRow;
  assistant_message: AiChatMessageRow;
  agent_state?: AiAgentStatePayload | null;
}

/** Prompt 模板行（ai_prompt；version 为整数，content 变更自动升版） */
export interface AiPromptRow extends AiAuditFields {
  id: number;
  name: string;
  code: string;
  scene: string;
  content: string;
  variables: string[];
  version: number;
  enabled: number;
}

/** Prompt 创建请求（PromptCreate） */
export interface AiPromptCreatePayload {
  name: string;
  code: string;
  scene?: string;
  content: string;
  variables?: string[] | null;
  version?: number;
  enabled?: number;
}

/** Prompt 更新请求（PromptUpdate） */
export interface AiPromptUpdatePayload {
  name?: string;
  scene?: string;
  content?: string;
  variables?: string[] | null;
  version?: number;
  enabled?: number;
}

/** 内置模板项（prompt_service.list_templates） */
export interface AiPromptTemplate {
  code: string;
  content: string;
  variables: string[];
  source: 'builtin' | 'custom';
}

/** 执行日志行（ai_execution_log.to_dict()） */
export interface AiExecutionLogRow {
  id: number;
  trace_id: string;
  user_id: string;
  /** chat/rag/agent/ask_data/embedding/model_test */
  scene: string;
  agent_code: string;
  model_name: string;
  input_text: string;
  output_text: string;
  sql_text: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  latency_ms: number;
  /** SUCCESS / FAILED */
  status: string;
  error_msg: string;
  extra: Record<string, unknown>;
  create_time?: string;
}
