"""ai 域 ORM 模型（与 sql/postgres/04_ai.sql 一一对应，共 11 张表）。

约定（契约 §9.5）：
- 公共字段：id BIGSERIAL、create_time/update_time TIMESTAMPTZ、
  create_by/update_by VARCHAR(64)、deleted SMALLINT 逻辑删除；
- ai_execution_log 为日志表：无 deleted/update_time，保留 90 天由归档脚本清理；
- ai_document_chunk.embedding vector(768)，维度须与 EMBEDDING_DIM 一致；
- 表结构由 SQL 脚本管理，本服务不 create_all（禁止运行时改表）。
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, List, Optional

from pgvector.sqlalchemy import Vector
from sqlalchemy import BigInteger, DateTime, Integer, Numeric, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# 向量维度（与 04_ai.sql vector(768) 一致；更换维度需重建列与 HNSW 索引）
EMBEDDING_DIM = 768


class Base(DeclarativeBase):
    """ORM 基类。"""


class TimestampMixin:
    """公共审计字段（create_time/update_time/create_by/update_by/deleted）。"""

    create_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now())
    update_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now())
    create_by: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    update_by: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    deleted: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)


class AiModelConfig(Base, TimestampMixin):
    """LLM 模型供应商配置（密钥只存环境变量名）。"""

    __tablename__ = "ai_model_config"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="ollama")
    model_name: Mapped[str] = mapped_column(String(128), nullable=False)
    base_url: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    api_key_env: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    temperature: Mapped[float] = mapped_column(Numeric(3, 2), nullable=False, default=0.70)
    max_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=2048)
    timeout_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=120)
    enabled: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    is_default: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    remark: Mapped[str] = mapped_column(String(512), nullable=False, default="")


class AiKnowledgeBase(Base, TimestampMixin):
    """知识库（id 即向量存储 collection 标识）。"""

    __tablename__ = "ai_knowledge_base"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    embedding_config_id: Mapped[Optional[int]] = mapped_column(BigInteger)
    chunk_size: Mapped[int] = mapped_column(Integer, nullable=False, default=500)
    chunk_overlap: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    doc_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")


class AiDocument(Base, TimestampMixin):
    """知识库文档（索引状态机 UPLOADED→PARSING→CHUNKING→EMBEDDING→INDEXED/FAILED）。"""

    __tablename__ = "ai_document"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    kb_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    file_type: Mapped[str] = mapped_column(String(16), nullable=False)
    file_path: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    file_size: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    chunk_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="UPLOADED")
    error_msg: Mapped[str] = mapped_column(Text, nullable=False, default="")


class AiDocumentChunk(Base, TimestampMixin):
    """文档切片与向量（pgvector 默认向量存储）。"""

    __tablename__ = "ai_document_chunk"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    kb_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    document_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    chunk_metadata: Mapped[dict] = mapped_column("metadata", JSONB, nullable=False, default=dict)
    embedding: Mapped[Optional[List[float]]] = mapped_column(Vector(EMBEDDING_DIM))


class AiEmbeddingConfig(Base, TimestampMixin):
    """Embedding 模型配置与版本管理。"""

    __tablename__ = "ai_embedding_config"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="ollama")
    model_name: Mapped[str] = mapped_column(String(128), nullable=False)
    dim: Mapped[int] = mapped_column(Integer, nullable=False, default=768)
    version: Mapped[str] = mapped_column(String(32), nullable=False, default="v1")
    base_url: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    api_key_env: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    batch_size: Mapped[int] = mapped_column(Integer, nullable=False, default=16)
    enabled: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    is_default: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    remark: Mapped[str] = mapped_column(String(512), nullable=False, default="")


class AiAgent(Base, TimestampMixin):
    """LangGraph Agent 配置（data/sql/knowledge/report）。"""

    __tablename__ = "ai_agent"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    model_config_id: Mapped[Optional[int]] = mapped_column(BigInteger)
    system_prompt: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tool_whitelist: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    workflow_config: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    max_steps: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    require_confirmation: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    enabled: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)


class AiAgentTool(Base, TimestampMixin):
    """Agent 工具白名单注册（风险级别/确认标记）。"""

    __tablename__ = "ai_agent_tool"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    agent_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    tool_name: Mapped[str] = mapped_column(String(64), nullable=False)
    tool_desc: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    permission_code: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    risk_level: Mapped[str] = mapped_column(String(16), nullable=False, default="low")
    requires_confirmation: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    enabled: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)


class AiPrompt(Base, TimestampMixin):
    """提示词模板（运行时覆盖内置模板）。"""

    __tablename__ = "ai_prompt"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    scene: Mapped[str] = mapped_column(String(32), nullable=False, default="rag")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    variables: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    enabled: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)


class AiChatSession(Base, TimestampMixin):
    """对话会话（多轮对话上下文载体）。"""

    __tablename__ = "ai_chat_session"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(256), nullable=False, default="新会话")
    agent_code: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    kb_id: Mapped[Optional[int]] = mapped_column(BigInteger)
    model_config_id: Mapped[Optional[int]] = mapped_column(BigInteger)
    message_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class AiChatMessage(Base, TimestampMixin):
    """对话消息（含引用来源与耗时统计）。"""

    __tablename__ = "ai_chat_message"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    citations: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    trace_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class AiExecutionLog(Base):
    """执行日志（LLM/RAG/Agent/问数审计；日志表无 deleted，保留 90 天）。"""

    __tablename__ = "ai_execution_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    trace_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    scene: Mapped[str] = mapped_column(String(32), nullable=False)
    agent_code: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    model_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    input_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    output_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sql_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    prompt_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="SUCCESS")
    error_msg: Mapped[str] = mapped_column(Text, nullable=False, default="")
    extra: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    create_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now())


def to_dict(instance: Base, exclude: tuple = ("embedding",)) -> dict:
    """ORM 行转 dict（datetime → ISO 字符串；默认排除向量列）。"""
    result: dict = {}
    for column in instance.__table__.columns:
        if column.name in exclude:
            continue
        value: Any = getattr(instance, column.key)
        if isinstance(value, datetime):
            value = value.isoformat()
        result[column.name] = value
    return result