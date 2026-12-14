-- ============================================================
-- 04_ai.sql  LLMOps 域（ai_*）表结构
-- 归属：ai 域（ai-api 读写，Java ai 模块只代理，禁止跨域写表）
-- 依赖：00_databases.sql 已在 idap 库启用 pgvector 扩展
-- 说明：
--   1. 公共字段：id BIGSERIAL 主键、create_time/update_time TIMESTAMPTZ、
--      create_by/update_by VARCHAR(64)、deleted SMALLINT 逻辑删除。
--   2. ai_execution_log 为日志表，不带 deleted，保留周期默认 90 天，
--      归档脚本见 scripts/migration（infra 域）。
--   3. ai_document_chunk.embedding 维度默认 768，必须与 EMBEDDING_DIM 一致；
--      更换维度时需重建该列与 HNSW 索引并全量重建向量。
-- ============================================================

-- ------------------------------------------------------------
-- 1. ai_model_config  LLM 模型供应商配置
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_model_config (
    id              BIGSERIAL PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    provider        VARCHAR(32)  NOT NULL DEFAULT 'ollama',
    model_name      VARCHAR(128) NOT NULL,
    base_url        VARCHAR(512) NOT NULL DEFAULT '',
    api_key_env     VARCHAR(128) NOT NULL DEFAULT '',
    temperature     NUMERIC(3,2) NOT NULL DEFAULT 0.70,
    max_tokens      INT          NOT NULL DEFAULT 2048,
    timeout_seconds INT          NOT NULL DEFAULT 120,
    enabled         SMALLINT     NOT NULL DEFAULT 1,
    is_default      SMALLINT     NOT NULL DEFAULT 0,
    remark          VARCHAR(512) NOT NULL DEFAULT '',
    create_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by       VARCHAR(64)  NOT NULL DEFAULT '',
    update_by       VARCHAR(64)  NOT NULL DEFAULT '',
    deleted         SMALLINT     NOT NULL DEFAULT 0,
    CONSTRAINT uk_ai_model_config_name UNIQUE (name)
);
COMMENT ON TABLE  ai_model_config IS 'LLM 模型供应商配置（密钥只存环境变量名，禁止存真实密钥）';
COMMENT ON COLUMN ai_model_config.id IS '主键';
COMMENT ON COLUMN ai_model_config.name IS '配置名称（唯一）';
COMMENT ON COLUMN ai_model_config.provider IS '供应商：ollama | openai_compatible';
COMMENT ON COLUMN ai_model_config.model_name IS '模型名称，如 qwen2.5:7b';
COMMENT ON COLUMN ai_model_config.base_url IS '服务地址，如 http://ollama:11434';
COMMENT ON COLUMN ai_model_config.api_key_env IS 'API Key 环境变量名（如 OPENAI_COMPATIBLE_API_KEY），不存密钥值';
COMMENT ON COLUMN ai_model_config.temperature IS '采样温度';
COMMENT ON COLUMN ai_model_config.max_tokens IS '最大生成 token 数';
COMMENT ON COLUMN ai_model_config.timeout_seconds IS '调用超时（秒）';
COMMENT ON COLUMN ai_model_config.enabled IS '是否启用：1 启用 0 停用';
COMMENT ON COLUMN ai_model_config.is_default IS '是否默认模型：1 是 0 否';
COMMENT ON COLUMN ai_model_config.remark IS '备注';
COMMENT ON COLUMN ai_model_config.create_time IS '创建时间';
COMMENT ON COLUMN ai_model_config.update_time IS '更新时间';
COMMENT ON COLUMN ai_model_config.create_by IS '创建人';
COMMENT ON COLUMN ai_model_config.update_by IS '更新人';
COMMENT ON COLUMN ai_model_config.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_model_config_provider ON ai_model_config (provider, enabled);

-- ------------------------------------------------------------
-- 2. ai_knowledge_base  知识库
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_knowledge_base (
    id                  BIGSERIAL PRIMARY KEY,
    name                VARCHAR(128) NOT NULL,
    code                VARCHAR(64)  NOT NULL,
    description         TEXT         NOT NULL DEFAULT '',
    embedding_config_id BIGINT,
    chunk_size          INT          NOT NULL DEFAULT 500,
    chunk_overlap       INT          NOT NULL DEFAULT 50,
    doc_count           INT          NOT NULL DEFAULT 0,
    status              VARCHAR(16)  NOT NULL DEFAULT 'active',
    create_time         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by           VARCHAR(64)  NOT NULL DEFAULT '',
    update_by           VARCHAR(64)  NOT NULL DEFAULT '',
    deleted             SMALLINT     NOT NULL DEFAULT 0,
    CONSTRAINT uk_ai_knowledge_base_code UNIQUE (code)
);
COMMENT ON TABLE  ai_knowledge_base IS '知识库（向量集合的逻辑分区，collection 名即知识库 id）';
COMMENT ON COLUMN ai_knowledge_base.id IS '主键，同时作为向量存储 collection 标识';
COMMENT ON COLUMN ai_knowledge_base.name IS '知识库名称';
COMMENT ON COLUMN ai_knowledge_base.code IS '知识库编码（唯一）';
COMMENT ON COLUMN ai_knowledge_base.description IS '描述';
COMMENT ON COLUMN ai_knowledge_base.embedding_config_id IS '关联 ai_embedding_config.id';
COMMENT ON COLUMN ai_knowledge_base.chunk_size IS '切片大小（字符数）';
COMMENT ON COLUMN ai_knowledge_base.chunk_overlap IS '切片重叠窗口（字符数）';
COMMENT ON COLUMN ai_knowledge_base.doc_count IS '文档数量（冗余统计）';
COMMENT ON COLUMN ai_knowledge_base.status IS '状态：active | disabled';
COMMENT ON COLUMN ai_knowledge_base.create_time IS '创建时间';
COMMENT ON COLUMN ai_knowledge_base.update_time IS '更新时间';
COMMENT ON COLUMN ai_knowledge_base.create_by IS '创建人';
COMMENT ON COLUMN ai_knowledge_base.update_by IS '更新人';
COMMENT ON COLUMN ai_knowledge_base.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_knowledge_base_status ON ai_knowledge_base (status, deleted);

-- ------------------------------------------------------------
-- 3. ai_document  知识库文档
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_document (
    id           BIGSERIAL PRIMARY KEY,
    kb_id        BIGINT       NOT NULL,
    name         VARCHAR(256) NOT NULL,
    file_type    VARCHAR(16)  NOT NULL,
    file_path    VARCHAR(512) NOT NULL DEFAULT '',
    file_size    BIGINT       NOT NULL DEFAULT 0,
    content_hash VARCHAR(64)  NOT NULL DEFAULT '',
    chunk_count  INT          NOT NULL DEFAULT 0,
    status       VARCHAR(16)  NOT NULL DEFAULT 'UPLOADED',
    error_msg    TEXT         NOT NULL DEFAULT '',
    create_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by    VARCHAR(64)  NOT NULL DEFAULT '',
    update_by    VARCHAR(64)  NOT NULL DEFAULT '',
    deleted      SMALLINT     NOT NULL DEFAULT 0
);
COMMENT ON TABLE  ai_document IS '知识库文档（索引状态机：UPLOADED→PARSING→CHUNKING→EMBEDDING→INDEXED / FAILED）';
COMMENT ON COLUMN ai_document.id IS '主键';
COMMENT ON COLUMN ai_document.kb_id IS '所属知识库 ai_knowledge_base.id';
COMMENT ON COLUMN ai_document.name IS '文档名称';
COMMENT ON COLUMN ai_document.file_type IS '文件类型：pdf | docx | txt | md';
COMMENT ON COLUMN ai_document.file_path IS '文件存储路径（本地上传目录）';
COMMENT ON COLUMN ai_document.file_size IS '文件大小（字节）';
COMMENT ON COLUMN ai_document.content_hash IS '文件内容 SHA-256，用于去重';
COMMENT ON COLUMN ai_document.chunk_count IS '切片数量';
COMMENT ON COLUMN ai_document.status IS '索引状态：UPLOADED/PARSING/CHUNKING/EMBEDDING/INDEXED/FAILED';
COMMENT ON COLUMN ai_document.error_msg IS '失败原因';
COMMENT ON COLUMN ai_document.create_time IS '创建时间';
COMMENT ON COLUMN ai_document.update_time IS '更新时间';
COMMENT ON COLUMN ai_document.create_by IS '创建人';
COMMENT ON COLUMN ai_document.update_by IS '更新人';
COMMENT ON COLUMN ai_document.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_document_kb ON ai_document (kb_id, deleted);
CREATE INDEX IF NOT EXISTS idx_ai_document_status ON ai_document (status);

-- ------------------------------------------------------------
-- 4. ai_document_chunk  文档切片（含 pgvector 向量列）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_document_chunk (
    id          BIGSERIAL PRIMARY KEY,
    kb_id       BIGINT      NOT NULL,
    document_id BIGINT      NOT NULL,
    chunk_index INT         NOT NULL DEFAULT 0,
    content     TEXT        NOT NULL,
    token_count INT         NOT NULL DEFAULT 0,
    metadata    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    embedding   vector(768),
    create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    create_by   VARCHAR(64) NOT NULL DEFAULT '',
    update_by   VARCHAR(64) NOT NULL DEFAULT '',
    deleted     SMALLINT    NOT NULL DEFAULT 0
);
COMMENT ON TABLE  ai_document_chunk IS '文档切片与向量（pgvector 默认向量存储；维度须与 EMBEDDING_DIM 一致，默认 768）';
COMMENT ON COLUMN ai_document_chunk.id IS '主键，向量记录 id 即该值';
COMMENT ON COLUMN ai_document_chunk.kb_id IS '所属知识库（向量 collection 逻辑分区键）';
COMMENT ON COLUMN ai_document_chunk.document_id IS '所属文档 ai_document.id';
COMMENT ON COLUMN ai_document_chunk.chunk_index IS '切片序号（从 0 开始）';
COMMENT ON COLUMN ai_document_chunk.content IS '切片文本内容';
COMMENT ON COLUMN ai_document_chunk.token_count IS '估算 token 数';
COMMENT ON COLUMN ai_document_chunk.metadata IS '元数据（文件名、页码、标题等，JSONB）';
COMMENT ON COLUMN ai_document_chunk.embedding IS '向量列，vector(768)，余弦相似度检索';
COMMENT ON COLUMN ai_document_chunk.create_time IS '创建时间';
COMMENT ON COLUMN ai_document_chunk.update_time IS '更新时间';
COMMENT ON COLUMN ai_document_chunk.create_by IS '创建人';
COMMENT ON COLUMN ai_document_chunk.update_by IS '更新人';
COMMENT ON COLUMN ai_document_chunk.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_chunk_kb ON ai_document_chunk (kb_id, deleted);
CREATE INDEX IF NOT EXISTS idx_ai_chunk_document ON ai_document_chunk (document_id, deleted);
-- HNSW 余弦索引（pgvector/pgvector:pg16 镜像自带 pgvector>=0.7，支持 hnsw）
CREATE INDEX IF NOT EXISTS idx_ai_chunk_embedding_hnsw
    ON ai_document_chunk USING hnsw (embedding vector_cosine_ops);
-- 全文检索索引（simple 配置；中文分词需 zhparser，未安装时关键词检索回退 ILIKE）
CREATE INDEX IF NOT EXISTS idx_ai_chunk_content_fts
    ON ai_document_chunk USING gin (to_tsvector('simple', content));

-- ------------------------------------------------------------
-- 5. ai_embedding_config  Embedding 模型配置（含版本管理）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_embedding_config (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(128) NOT NULL,
    provider    VARCHAR(32)  NOT NULL DEFAULT 'ollama',
    model_name  VARCHAR(128) NOT NULL,
    dim         INT          NOT NULL DEFAULT 768,
    version     VARCHAR(32)  NOT NULL DEFAULT 'v1',
    base_url    VARCHAR(512) NOT NULL DEFAULT '',
    api_key_env VARCHAR(128) NOT NULL DEFAULT '',
    batch_size  INT          NOT NULL DEFAULT 16,
    enabled     SMALLINT     NOT NULL DEFAULT 1,
    is_default  SMALLINT     NOT NULL DEFAULT 0,
    remark      VARCHAR(512) NOT NULL DEFAULT '',
    create_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by   VARCHAR(64)  NOT NULL DEFAULT '',
    update_by   VARCHAR(64)  NOT NULL DEFAULT '',
    deleted     SMALLINT     NOT NULL DEFAULT 0,
    CONSTRAINT uk_ai_embedding_config_name UNIQUE (name)
);
COMMENT ON TABLE  ai_embedding_config IS 'Embedding 模型配置与版本管理（换模型/版本须重建向量）';
COMMENT ON COLUMN ai_embedding_config.id IS '主键';
COMMENT ON COLUMN ai_embedding_config.name IS '配置名称（唯一）';
COMMENT ON COLUMN ai_embedding_config.provider IS '供应商：ollama | openai_compatible | local';
COMMENT ON COLUMN ai_embedding_config.model_name IS '模型名称，如 nomic-embed-text';
COMMENT ON COLUMN ai_embedding_config.dim IS '向量维度，必须与 ai_document_chunk.embedding 维度一致';
COMMENT ON COLUMN ai_embedding_config.version IS '向量模型版本号（如 v1），用于版本管理与重建追踪';
COMMENT ON COLUMN ai_embedding_config.base_url IS '服务地址';
COMMENT ON COLUMN ai_embedding_config.api_key_env IS 'API Key 环境变量名，不存密钥值';
COMMENT ON COLUMN ai_embedding_config.batch_size IS '批量向量化批大小';
COMMENT ON COLUMN ai_embedding_config.enabled IS '是否启用：1 启用 0 停用';
COMMENT ON COLUMN ai_embedding_config.is_default IS '是否默认：1 是 0 否';
COMMENT ON COLUMN ai_embedding_config.remark IS '备注';
COMMENT ON COLUMN ai_embedding_config.create_time IS '创建时间';
COMMENT ON COLUMN ai_embedding_config.update_time IS '更新时间';
COMMENT ON COLUMN ai_embedding_config.create_by IS '创建人';
COMMENT ON COLUMN ai_embedding_config.update_by IS '更新人';
COMMENT ON COLUMN ai_embedding_config.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_embedding_config_provider ON ai_embedding_config (provider, enabled);

-- ------------------------------------------------------------
-- 6. ai_agent  LangGraph Agent 配置
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_agent (
    id                   BIGSERIAL PRIMARY KEY,
    name                 VARCHAR(128) NOT NULL,
    code                 VARCHAR(64)  NOT NULL,
    description          TEXT         NOT NULL DEFAULT '',
    model_config_id      BIGINT,
    system_prompt        TEXT         NOT NULL DEFAULT '',
    tool_whitelist       JSONB        NOT NULL DEFAULT '[]'::jsonb,
    workflow_config      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    max_steps            INT          NOT NULL DEFAULT 10,
    require_confirmation SMALLINT     NOT NULL DEFAULT 0,
    enabled              SMALLINT     NOT NULL DEFAULT 1,
    create_time          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by            VARCHAR(64)  NOT NULL DEFAULT '',
    update_by            VARCHAR(64)  NOT NULL DEFAULT '',
    deleted              SMALLINT     NOT NULL DEFAULT 0,
    CONSTRAINT uk_ai_agent_code UNIQUE (code)
);
COMMENT ON TABLE  ai_agent IS 'LangGraph Agent 配置（Data/SQL/Knowledge/Report）';
COMMENT ON COLUMN ai_agent.id IS '主键';
COMMENT ON COLUMN ai_agent.name IS 'Agent 名称';
COMMENT ON COLUMN ai_agent.code IS 'Agent 编码：data | sql | knowledge | report';
COMMENT ON COLUMN ai_agent.description IS '职责描述';
COMMENT ON COLUMN ai_agent.model_config_id IS '关联 ai_model_config.id，空则用默认模型';
COMMENT ON COLUMN ai_agent.system_prompt IS '系统提示词';
COMMENT ON COLUMN ai_agent.tool_whitelist IS '工具白名单（工具名 JSON 数组），调用必须在白名单内';
COMMENT ON COLUMN ai_agent.workflow_config IS '工作流设计器配置（reactflow nodes/edges JSON）';
COMMENT ON COLUMN ai_agent.max_steps IS '最大执行步数（防死循环）';
COMMENT ON COLUMN ai_agent.require_confirmation IS '高风险操作是否需要人工确认：1 是 0 否';
COMMENT ON COLUMN ai_agent.enabled IS '是否启用：1 启用 0 停用';
COMMENT ON COLUMN ai_agent.create_time IS '创建时间';
COMMENT ON COLUMN ai_agent.update_time IS '更新时间';
COMMENT ON COLUMN ai_agent.create_by IS '创建人';
COMMENT ON COLUMN ai_agent.update_by IS '更新人';
COMMENT ON COLUMN ai_agent.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_agent_enabled ON ai_agent (enabled, deleted);

-- ------------------------------------------------------------
-- 7. ai_agent_tool  Agent 工具白名单注册
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_agent_tool (
    id                    BIGSERIAL PRIMARY KEY,
    agent_id              BIGINT       NOT NULL,
    tool_name             VARCHAR(64)  NOT NULL,
    tool_desc             VARCHAR(512) NOT NULL DEFAULT '',
    permission_code       VARCHAR(128) NOT NULL DEFAULT '',
    risk_level            VARCHAR(16)  NOT NULL DEFAULT 'low',
    requires_confirmation SMALLINT     NOT NULL DEFAULT 0,
    enabled               SMALLINT     NOT NULL DEFAULT 1,
    create_time           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by             VARCHAR(64)  NOT NULL DEFAULT '',
    update_by             VARCHAR(64)  NOT NULL DEFAULT '',
    deleted               SMALLINT     NOT NULL DEFAULT 0,
    CONSTRAINT uk_ai_agent_tool UNIQUE (agent_id, tool_name)
);
COMMENT ON TABLE  ai_agent_tool IS 'Agent 工具白名单注册（工具调用必须命中白名单）';
COMMENT ON COLUMN ai_agent_tool.id IS '主键';
COMMENT ON COLUMN ai_agent_tool.agent_id IS '所属 Agent ai_agent.id';
COMMENT ON COLUMN ai_agent_tool.tool_name IS '工具名（与 ai-platform/tools 注册名一致）';
COMMENT ON COLUMN ai_agent_tool.tool_desc IS '工具描述';
COMMENT ON COLUMN ai_agent_tool.permission_code IS '权限编码，如 ai:askdata:query';
COMMENT ON COLUMN ai_agent_tool.risk_level IS '风险级别：low | medium | high';
COMMENT ON COLUMN ai_agent_tool.requires_confirmation IS '调用前是否需人工确认：1 是 0 否';
COMMENT ON COLUMN ai_agent_tool.enabled IS '是否启用：1 启用 0 停用';
COMMENT ON COLUMN ai_agent_tool.create_time IS '创建时间';
COMMENT ON COLUMN ai_agent_tool.update_time IS '更新时间';
COMMENT ON COLUMN ai_agent_tool.create_by IS '创建人';
COMMENT ON COLUMN ai_agent_tool.update_by IS '更新人';
COMMENT ON COLUMN ai_agent_tool.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_agent_tool_agent ON ai_agent_tool (agent_id, enabled);

-- ------------------------------------------------------------
-- 8. ai_prompt  提示词模板
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_prompt (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(128) NOT NULL,
    code        VARCHAR(64)  NOT NULL,
    scene       VARCHAR(32)  NOT NULL DEFAULT 'rag',
    content     TEXT         NOT NULL,
    variables   JSONB        NOT NULL DEFAULT '[]'::jsonb,
    version     INT          NOT NULL DEFAULT 1,
    enabled     SMALLINT     NOT NULL DEFAULT 1,
    create_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by   VARCHAR(64)  NOT NULL DEFAULT '',
    update_by   VARCHAR(64)  NOT NULL DEFAULT '',
    deleted     SMALLINT     NOT NULL DEFAULT 0,
    CONSTRAINT uk_ai_prompt_code UNIQUE (code)
);
COMMENT ON TABLE  ai_prompt IS '提示词模板（RAG/SQL 生成/报告/问数分析等场景）';
COMMENT ON COLUMN ai_prompt.id IS '主键';
COMMENT ON COLUMN ai_prompt.name IS '模板名称';
COMMENT ON COLUMN ai_prompt.code IS '模板编码（唯一），如 rag_answer / sql_generation';
COMMENT ON COLUMN ai_prompt.scene IS '场景：rag | sql | report | ask_data | rewrite | rerank';
COMMENT ON COLUMN ai_prompt.content IS '模板内容，占位符形如 {question}';
COMMENT ON COLUMN ai_prompt.variables IS '变量名列表（JSON 数组）';
COMMENT ON COLUMN ai_prompt.version IS '版本号';
COMMENT ON COLUMN ai_prompt.enabled IS '是否启用：1 启用 0 停用';
COMMENT ON COLUMN ai_prompt.create_time IS '创建时间';
COMMENT ON COLUMN ai_prompt.update_time IS '更新时间';
COMMENT ON COLUMN ai_prompt.create_by IS '创建人';
COMMENT ON COLUMN ai_prompt.update_by IS '更新人';
COMMENT ON COLUMN ai_prompt.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_prompt_scene ON ai_prompt (scene, enabled);

-- ------------------------------------------------------------
-- 9. ai_chat_session  对话会话
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_chat_session (
    id              BIGSERIAL PRIMARY KEY,
    user_id         VARCHAR(64)  NOT NULL,
    title           VARCHAR(256) NOT NULL DEFAULT '新会话',
    agent_code      VARCHAR(64)  NOT NULL DEFAULT '',
    kb_id           BIGINT,
    model_config_id BIGINT,
    message_count   INT          NOT NULL DEFAULT 0,
    create_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by       VARCHAR(64)  NOT NULL DEFAULT '',
    update_by       VARCHAR(64)  NOT NULL DEFAULT '',
    deleted         SMALLINT     NOT NULL DEFAULT 0
);
COMMENT ON TABLE  ai_chat_session IS '对话会话（多轮对话上下文载体）';
COMMENT ON COLUMN ai_chat_session.id IS '主键';
COMMENT ON COLUMN ai_chat_session.user_id IS '用户 id（来自 JWT sub / X-User-Id）';
COMMENT ON COLUMN ai_chat_session.title IS '会话标题';
COMMENT ON COLUMN ai_chat_session.agent_code IS '绑定 Agent 编码，空为普通 RAG/LLM 对话';
COMMENT ON COLUMN ai_chat_session.kb_id IS '绑定知识库 id（RAG 对话）';
COMMENT ON COLUMN ai_chat_session.model_config_id IS '绑定模型配置 id';
COMMENT ON COLUMN ai_chat_session.message_count IS '消息数（冗余统计）';
COMMENT ON COLUMN ai_chat_session.create_time IS '创建时间';
COMMENT ON COLUMN ai_chat_session.update_time IS '更新时间';
COMMENT ON COLUMN ai_chat_session.create_by IS '创建人';
COMMENT ON COLUMN ai_chat_session.update_by IS '更新人';
COMMENT ON COLUMN ai_chat_session.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_chat_session_user ON ai_chat_session (user_id, deleted, update_time);

-- ------------------------------------------------------------
-- 10. ai_chat_message  对话消息
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_chat_message (
    id          BIGSERIAL PRIMARY KEY,
    session_id  BIGINT      NOT NULL,
    role        VARCHAR(16) NOT NULL,
    content     TEXT        NOT NULL,
    citations   JSONB       NOT NULL DEFAULT '[]'::jsonb,
    tokens      INT         NOT NULL DEFAULT 0,
    latency_ms  INT         NOT NULL DEFAULT 0,
    trace_id    VARCHAR(64) NOT NULL DEFAULT '',
    create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    create_by   VARCHAR(64) NOT NULL DEFAULT '',
    update_by   VARCHAR(64) NOT NULL DEFAULT '',
    deleted     SMALLINT    NOT NULL DEFAULT 0
);
COMMENT ON TABLE  ai_chat_message IS '对话消息（含引用来源与耗时统计）';
COMMENT ON COLUMN ai_chat_message.id IS '主键';
COMMENT ON COLUMN ai_chat_message.session_id IS '所属会话 ai_chat_session.id';
COMMENT ON COLUMN ai_chat_message.role IS '角色：user | assistant | system';
COMMENT ON COLUMN ai_chat_message.content IS '消息内容';
COMMENT ON COLUMN ai_chat_message.citations IS '引用来源（JSON 数组：chunkId/documentId/documentName/score/snippet）';
COMMENT ON COLUMN ai_chat_message.tokens IS '总 token 数';
COMMENT ON COLUMN ai_chat_message.latency_ms IS '生成耗时（毫秒）';
COMMENT ON COLUMN ai_chat_message.trace_id IS '链路追踪 id';
COMMENT ON COLUMN ai_chat_message.create_time IS '创建时间';
COMMENT ON COLUMN ai_chat_message.update_time IS '更新时间';
COMMENT ON COLUMN ai_chat_message.create_by IS '创建人';
COMMENT ON COLUMN ai_chat_message.update_by IS '更新人';
COMMENT ON COLUMN ai_chat_message.deleted IS '逻辑删除：0 正常 1 删除';
CREATE INDEX IF NOT EXISTS idx_ai_chat_message_session ON ai_chat_message (session_id, deleted, create_time);

-- ------------------------------------------------------------
-- 11. ai_execution_log  执行日志（LLM/RAG/Agent/问数审计）
--     日志表：不带 deleted；保留周期默认 90 天，超期由归档脚本清理
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_execution_log (
    id                BIGSERIAL PRIMARY KEY,
    trace_id          VARCHAR(64)  NOT NULL DEFAULT '',
    user_id           VARCHAR(64)  NOT NULL DEFAULT '',
    scene             VARCHAR(32)  NOT NULL,
    agent_code        VARCHAR(64)  NOT NULL DEFAULT '',
    model_name        VARCHAR(128) NOT NULL DEFAULT '',
    input_text        TEXT         NOT NULL DEFAULT '',
    output_text       TEXT         NOT NULL DEFAULT '',
    sql_text          TEXT         NOT NULL DEFAULT '',
    prompt_tokens     INT          NOT NULL DEFAULT 0,
    completion_tokens INT          NOT NULL DEFAULT 0,
    total_tokens      INT          NOT NULL DEFAULT 0,
    latency_ms        INT          NOT NULL DEFAULT 0,
    status            VARCHAR(16)  NOT NULL DEFAULT 'SUCCESS',
    error_msg         TEXT         NOT NULL DEFAULT '',
    extra             JSONB        NOT NULL DEFAULT '{}'::jsonb,
    create_time       TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE  ai_execution_log IS 'LLM/RAG/Agent/智能问数执行日志与 SQL 审计；保留周期默认 90 天，归档脚本见 scripts/migration';
COMMENT ON COLUMN ai_execution_log.id IS '主键';
COMMENT ON COLUMN ai_execution_log.trace_id IS '链路追踪 id（与响应 traceId 一致）';
COMMENT ON COLUMN ai_execution_log.user_id IS '用户身份（JWT sub / X-User-Id，审计与脱敏依据）';
COMMENT ON COLUMN ai_execution_log.scene IS '场景：chat | rag | agent | ask_data | embedding | model_test';
COMMENT ON COLUMN ai_execution_log.agent_code IS 'Agent 编码（agent 场景）';
COMMENT ON COLUMN ai_execution_log.model_name IS '模型名称';
COMMENT ON COLUMN ai_execution_log.input_text IS '输入（问题/Prompt 摘要）';
COMMENT ON COLUMN ai_execution_log.output_text IS '输出（答案/结果摘要）';
COMMENT ON COLUMN ai_execution_log.sql_text IS '问数场景生成并通过校验的 SQL（审计）';
COMMENT ON COLUMN ai_execution_log.prompt_tokens IS '输入 token 数';
COMMENT ON COLUMN ai_execution_log.completion_tokens IS '输出 token 数';
COMMENT ON COLUMN ai_execution_log.total_tokens IS '总 token 数';
COMMENT ON COLUMN ai_execution_log.latency_ms IS '耗时（毫秒）';
COMMENT ON COLUMN ai_execution_log.status IS '状态：SUCCESS | FAILED';
COMMENT ON COLUMN ai_execution_log.error_msg IS '错误信息';
COMMENT ON COLUMN ai_execution_log.extra IS '扩展信息（RAG 检索命中、Agent 工具调用、各阶段耗时等 JSON）';
COMMENT ON COLUMN ai_execution_log.create_time IS '创建时间';
CREATE INDEX IF NOT EXISTS idx_ai_execution_log_trace ON ai_execution_log (trace_id);
CREATE INDEX IF NOT EXISTS idx_ai_execution_log_user_time ON ai_execution_log (user_id, create_time);
CREATE INDEX IF NOT EXISTS idx_ai_execution_log_scene_time ON ai_execution_log (scene, create_time);

-- ------------------------------------------------------------
-- 种子数据（开发默认值；密钥一律走环境变量，不落库）
-- ------------------------------------------------------------
INSERT INTO ai_model_config (name, provider, model_name, base_url, api_key_env, temperature, max_tokens, timeout_seconds, enabled, is_default, remark, create_by)
VALUES
    ('ollama-default', 'ollama', 'qwen2.5:7b', 'http://ollama:11434', '', 0.70, 2048, 120, 1, 1, 'Ollama 本地/远程默认模型', 'system'),
    ('openai-compatible', 'openai_compatible', '', '', 'OPENAI_COMPATIBLE_API_KEY', 0.70, 2048, 120, 0, 0, 'OpenAI 兼容 API，配置 base_url/model 后启用', 'system')
ON CONFLICT (name) DO NOTHING;

INSERT INTO ai_embedding_config (name, provider, model_name, dim, version, base_url, api_key_env, batch_size, enabled, is_default, remark, create_by)
VALUES
    ('ollama-embedding', 'ollama', 'nomic-embed-text', 768, 'v1', 'http://ollama:11434', '', 16, 1, 1, 'Ollama 默认 Embedding（768 维）', 'system'),
    ('local-hashing', 'local', 'hashing-v1', 768, 'v1', '', '', 64, 1, 0, '本地特征哈希降级实现（开发/测试用，无语义能力）', 'system')
ON CONFLICT (name) DO NOTHING;

INSERT INTO ai_knowledge_base (name, code, description, embedding_config_id, chunk_size, chunk_overlap, create_by)
SELECT '电商业务知识库', 'ecom_demo', '订单业务说明文档知识库（端到端示例 13.5）', c.id, 500, 50, 'system'
FROM ai_embedding_config c WHERE c.name = 'ollama-embedding'
ON CONFLICT (code) DO NOTHING;

INSERT INTO ai_agent (name, code, description, system_prompt, tool_whitelist, max_steps, require_confirmation, create_by)
VALUES
    ('Data Agent', 'data', '数据分析：查询 Doris 数据并给出分析结论',
     '你是数据分析助手，可调用白名单工具查询数据并分析，回答使用中文。',
     '["doris_metadata", "doris_query", "echarts_option"]'::jsonb, 10, 0, 'system'),
    ('SQL Agent', 'sql', '自然语言转 SQL：生成只读 SQL 并安全校验后执行',
     '你是 SQL 生成助手，只允许生成 Doris SELECT 查询，禁止任何 DDL/DML。',
     '["doris_metadata", "doris_query"]'::jsonb, 10, 1, 'system'),
    ('Knowledge Agent', 'knowledge', '知识库问答：检索知识库并带引用回答',
     '你是知识库问答助手，基于检索到的上下文回答，并给出引用来源。',
     '["knowledge_search"]'::jsonb, 10, 0, 'system'),
    ('Report Agent', 'report', '自动报告生成：汇总数据与知识生成结构化报告',
     '你是报告撰写助手，输出结构化 Markdown 报告，数据必须来自工具查询结果。',
     '["doris_query", "knowledge_search", "report_generate"]'::jsonb, 10, 0, 'system')
ON CONFLICT (code) DO NOTHING;

INSERT INTO ai_agent_tool (agent_id, tool_name, tool_desc, permission_code, risk_level, requires_confirmation, create_by)
SELECT a.id, t.tool_name, t.tool_desc, t.permission_code, t.risk_level, t.requires_confirmation, 'system'
FROM ai_agent a
JOIN (VALUES
    ('data', 'doris_metadata', '读取 Doris 库表结构与元数据', 'ai:askdata:query', 'low', 0),
    ('data', 'doris_query', 'Doris 只读查询（AST 校验+白名单+LIMIT+超时）', 'ai:askdata:query', 'medium', 0),
    ('data', 'echarts_option', '根据查询结果生成 ECharts 图表配置', 'ai:askdata:query', 'low', 0),
    ('sql', 'doris_metadata', '读取 Doris 库表结构与元数据', 'ai:askdata:query', 'low', 0),
    ('sql', 'doris_query', 'Doris 只读查询（AST 校验+白名单+LIMIT+超时）', 'ai:askdata:query', 'high', 1),
    ('knowledge', 'knowledge_search', '知识库混合检索（向量+关键词+重排）', 'ai:rag:query', 'low', 0),
    ('report', 'doris_query', 'Doris 只读查询（AST 校验+白名单+LIMIT+超时）', 'ai:askdata:query', 'medium', 0),
    ('report', 'knowledge_search', '知识库混合检索（向量+关键词+重排）', 'ai:rag:query', 'low', 0),
    ('report', 'report_generate', '基于数据与上下文生成 Markdown 报告', 'ai:agent:run', 'low', 0)
) AS t(agent_code, tool_name, tool_desc, permission_code, risk_level, requires_confirmation)
    ON t.agent_code = a.code
ON CONFLICT (agent_id, tool_name) DO NOTHING;

INSERT INTO ai_prompt (name, code, scene, content, variables, create_by)
VALUES
    ('RAG 回答模板', 'rag_answer', 'rag',
     '你是企业知识库问答助手。请严格依据以下上下文回答问题，回答使用中文；上下文不足以回答时明确说明，不要编造。' || chr(10) || chr(10) || '上下文：' || chr(10) || '{context}' || chr(10) || chr(10) || '问题：{question}',
     '["context", "question"]'::jsonb, 'system'),
    ('Query 改写模板', 'query_rewrite', 'rewrite',
     '根据多轮对话历史，把用户最新问题改写为独立、完整、适合检索的查询（保留原意，输出改写后的问题本身，不要解释）。' || chr(10) || '对话历史：' || chr(10) || '{history}' || chr(10) || '最新问题：{question}',
     '["history", "question"]'::jsonb, 'system'),
    ('SQL 生成模板', 'sql_generation', 'sql',
     '你是 Doris SQL 专家。根据表结构与用户问题生成一条只读 SELECT 查询（Doris 方言）：只输出 SQL 本身，不要解释；必须带 LIMIT；禁止 DDL/DML/多语句；只能使用给定的表和字段。' || chr(10) || chr(10) || '表结构：' || chr(10) || '{schema}' || chr(10) || chr(10) || '用户问题：{question}',
     '["schema", "question"]'::jsonb, 'system'),
    ('问数分析模板', 'ask_data_analysis', 'ask_data',
     '你是数据分析师。根据用户问题、执行的 SQL 与查询结果，用中文给出简洁的分析结论（趋势、对比、异常与建议），不要编造数据中不存在的数字。' || chr(10) || chr(10) || '问题：{question}' || chr(10) || 'SQL：{sql}' || chr(10) || '查询结果（JSON）：{result}',
     '["question", "sql", "result"]'::jsonb, 'system'),
    ('报告生成模板', 'report_generation', 'report',
     '你是报告撰写助手。基于主题、数据与知识上下文，输出结构化中文 Markdown 报告（概述/数据洞察/结论与建议），数据必须来自给定材料。' || chr(10) || chr(10) || '主题：{topic}' || chr(10) || '数据材料：' || chr(10) || '{data}' || chr(10) || '知识上下文：' || chr(10) || '{context}',
     '["topic", "data", "context"]'::jsonb, 'system'),
    ('Rerank 打分模板', 'rerank_score', 'rerank',
     '判断文档与问题的相关性，输出 0 到 1 之间的小数（只输出数字）。' || chr(10) || '问题：{question}' || chr(10) || '文档：{document}',
     '["question", "document"]'::jsonb, 'system')
ON CONFLICT (code) DO NOTHING;
