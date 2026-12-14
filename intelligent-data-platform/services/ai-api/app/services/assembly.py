"""AI 组件装配中心：从数据库配置构建 ai-platform 库实例（进程内缓存）。

装配规则：
- LLM / Embedder：按 ai_model_config / ai_embedding_config 行构建，
  密钥从 api_key_env 指定的环境变量读取；无配置行时回退环境变量默认；
- 向量存储：按 VECTOR_STORE（pgvector 传 engine；milvus 读 host/port）；
- 执行记录器：local_sink 写 ai_execution_log（trace_id/user_id 取链路上下文），
  Langfuse 配置存在时同步上报（失败降级本地）；
- Prompt：ai_prompt 启用行覆盖内置模板；
- Agent：按 ai_agent + ai_agent_tool 装配四个 LangGraph Agent，
  实例进程内缓存以保留 MemorySaver 检查点（thread_id 会话状态）；
  配置指纹变化时重建（检查点随之重置）。

重依赖（httpx/sqlglot/langgraph/pymilvus）一律在函数内导入，
保证纯逻辑模块可独立测试、启动不触发外部连接。
"""
from __future__ import annotations

import hashlib
import json
import logging
import threading
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_engine, session_scope
from app.core.logging import trace_id_var, user_id_var
from app.core.response import BizError, CODE_BAD_REQUEST, CODE_NOT_FOUND
from app.models.ai import (
    AiAgent, AiAgentTool, AiEmbeddingConfig, AiExecutionLog, AiModelConfig, AiPrompt,
)

logger = logging.getLogger(__name__)

_lock = threading.RLock()
_llm_cache: dict = {}
_embedder_cache: dict = {}
_vectorstore = None
_recorder = None
_doris = None
_prompt_cache: dict = {"fp": None, "manager": None}
_registry_cache: dict = {"fp": None, "registry": None}

# Agent 编码 → 实现类（延迟导入后填充）
_AGENT_CODES = ("data", "sql", "knowledge", "report")


def invalidate() -> None:
    """配置变更后清空装配缓存（模型/Embedding/模板/Agent 写操作调用）。"""
    with _lock:
        _llm_cache.clear()
        _embedder_cache.clear()
        _prompt_cache.update(fp=None, manager=None)
        _registry_cache.update(fp=None, registry=None)


def close_all() -> None:
    """服务关闭时释放底层连接（尽力而为）。"""
    with _lock:
        for instance in list(_llm_cache.values()) + list(_embedder_cache.values()):
            try:
                instance.close()
            except Exception:
                logger.exception("关闭 LLM/Embedder 连接失败")
        _llm_cache.clear()
        _embedder_cache.clear()
        for obj in (_recorder, _doris, _vectorstore):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    logger.exception("关闭组件连接失败")


# ------------------------------------------------------------
# LLM
# ------------------------------------------------------------
def load_model_config(db: Session, config_id: Optional[int] = None) -> Optional[AiModelConfig]:
    """读取模型配置行：指定 id 或默认启用行；无行返回 None（环境兜底）。"""
    if config_id is not None:
        row = db.get(AiModelConfig, config_id)
        if row is None or row.deleted == 1:
            raise BizError(CODE_NOT_FOUND, f"模型配置不存在: {config_id}")
        if row.enabled != 1:
            raise BizError(CODE_BAD_REQUEST, f"模型配置已停用: {row.name}")
        return row
    return db.execute(
        select(AiModelConfig).where(AiModelConfig.deleted == 0, AiModelConfig.enabled == 1)
        .order_by(AiModelConfig.is_default.desc(), AiModelConfig.id.asc()).limit(1)
    ).scalar_one_or_none()


def _build_llm(row: Optional[AiModelConfig]):
    from llm import create_llm

    if row is None:
        # 环境兜底（LLM_PROVIDER / OLLAMA_BASE_URL / OLLAMA_MODEL）
        return create_llm()
    return create_llm(
        provider=row.provider, model=row.model_name,
        base_url=row.base_url or None, api_key_env=row.api_key_env or None,
        temperature=float(row.temperature), max_tokens=row.max_tokens,
        timeout_seconds=row.timeout_seconds,
    )


def get_llm(db: Session, config_id: Optional[int] = None):
    """获取 LLM 实例（按配置指纹缓存，复用底层连接）。"""
    row = load_model_config(db, config_id)
    if row is None:
        settings = get_settings()
        key = ("env", settings.llm_provider, settings.ollama_base_url, settings.ollama_model)
    else:
        key = ("row", row.id, str(row.update_time), row.provider, row.model_name,
               row.base_url, row.api_key_env, float(row.temperature),
               row.max_tokens, row.timeout_seconds)
    with _lock:
        if key not in _llm_cache:
            _llm_cache[key] = _build_llm(row)
        return _llm_cache[key]


# ------------------------------------------------------------
# Embedding
# ------------------------------------------------------------
def load_embedding_config(db: Session, config_id: Optional[int] = None) -> Optional[AiEmbeddingConfig]:
    """读取 Embedding 配置行：指定 id 或默认启用行。"""
    if config_id is not None:
        row = db.get(AiEmbeddingConfig, config_id)
        if row is None or row.deleted == 1:
            raise BizError(CODE_NOT_FOUND, f"Embedding 配置不存在: {config_id}")
        if row.enabled != 1:
            raise BizError(CODE_BAD_REQUEST, f"Embedding 配置已停用: {row.name}")
        return row
    return db.execute(
        select(AiEmbeddingConfig)
        .where(AiEmbeddingConfig.deleted == 0, AiEmbeddingConfig.enabled == 1)
        .order_by(AiEmbeddingConfig.is_default.desc(), AiEmbeddingConfig.id.asc()).limit(1)
    ).scalar_one_or_none()


def get_embedder(db: Session, config_id: Optional[int] = None):
    """获取 Embedder 实例（维度必须与 EMBEDDING_DIM/向量列一致）。"""
    settings = get_settings()
    row = load_embedding_config(db, config_id)
    if row is None:
        key = ("env", settings.embedding_provider, settings.embedding_model,
               settings.embedding_dim)
        dim = settings.embedding_dim
        provider, model, version = settings.embedding_provider, settings.embedding_model, "v1"
        base_url, api_key_env, batch_size = None, None, 16
    else:
        if row.dim != settings.embedding_dim:
            raise BizError(
                CODE_BAD_REQUEST,
                f"Embedding 维度 {row.dim} 与 EMBEDDING_DIM={settings.embedding_dim} 不一致；"
                "更换维度需重建向量列并全量重建向量")
        key = ("row", row.id, str(row.update_time), row.provider, row.model_name,
               row.dim, row.version, row.base_url, row.api_key_env, row.batch_size)
        dim = row.dim
        provider, model, version = row.provider, row.model_name, row.version
        base_url, api_key_env, batch_size = row.base_url or None, row.api_key_env or None, row.batch_size
    with _lock:
        if key not in _embedder_cache:
            from embedding import create_embedder

            _embedder_cache[key] = create_embedder(
                provider=provider, model=model, dim=dim, version=version,
                base_url=base_url, api_key_env=api_key_env, batch_size=batch_size)
        return _embedder_cache[key]


# ------------------------------------------------------------
# 向量存储 / Doris / 执行记录器
# ------------------------------------------------------------
def get_vectorstore():
    """获取向量存储（VECTOR_STORE：pgvector 默认 / milvus / memory 测试）。"""
    global _vectorstore
    with _lock:
        if _vectorstore is None:
            from vectorstore import create_vectorstore

            settings = get_settings()
            kwargs = {}
            if settings.vector_store == "pgvector":
                kwargs["engine"] = get_engine()
            elif settings.vector_store == "milvus":
                kwargs["host"] = settings.milvus_host
                kwargs["port"] = settings.milvus_port
            _vectorstore = create_vectorstore(
                provider=settings.vector_store, dim=settings.embedding_dim, **kwargs)
        return _vectorstore


def get_doris():
    """获取 Doris 只读客户端（FE HTTP Query API，只读账号环境变量）。"""
    global _doris
    with _lock:
        if _doris is None:
            from ask_data import DorisClient

            settings = get_settings()
            _doris = DorisClient(
                fe_host=settings.doris_fe_host, http_port=settings.doris_http_port,
                user=settings.doris_readonly_user,
                password=settings.doris_readonly_password)
        return _doris


def _execution_sink(data: dict) -> None:
    """本地执行日志 sink：写 ai_execution_log（独立会话，短事务）。"""
    with session_scope() as session:
        session.add(AiExecutionLog(
            trace_id=data.get("trace_id") or trace_id_var.get(""),
            user_id=data.get("user_id") or user_id_var.get(""),
            scene=data.get("scene", "chat"),
            agent_code=data.get("agent_code", ""),
            model_name=data.get("model_name", ""),
            input_text=data.get("input_text", ""),
            output_text=data.get("output_text", ""),
            sql_text=data.get("sql_text", ""),
            prompt_tokens=int(data.get("prompt_tokens", 0)),
            completion_tokens=int(data.get("completion_tokens", 0)),
            total_tokens=int(data.get("total_tokens", 0)),
            latency_ms=int(data.get("latency_ms", 0)),
            status=data.get("status", "SUCCESS"),
            error_msg=data.get("error_msg", ""),
            extra=data.get("extra") or {},
        ))


def get_recorder():
    """获取执行记录器（本地 ai_execution_log 必走，Langfuse 可选）。"""
    global _recorder
    with _lock:
        if _recorder is None:
            from observability import ExecutionRecorder

            settings = get_settings()
            _recorder = ExecutionRecorder(
                local_sink=_execution_sink,
                langfuse_host=settings.langfuse_host or None,
                langfuse_public_key=settings.langfuse_public_key or None,
                langfuse_secret_key=settings.langfuse_secret_key or None)
        return _recorder


def record_execution(scene: str, user_id: str = "", model_name: str = "",
                     input_text: str = "", output_text: str = "",
                     total_tokens: int = 0, latency_ms: int = 0,
                     status: str = "SUCCESS", error_msg: str = "",
                     extra: Optional[dict] = None, trace_id: str = "",
                     agent_code: str = "", sql_text: str = "",
                     prompt_tokens: int = 0, completion_tokens: int = 0) -> None:
    """服务层统一执行记录入口（RAG/对话/模型测试等场景）。"""
    from observability import ExecutionRecord

    get_recorder().record(ExecutionRecord(
        trace_id=trace_id or trace_id_var.get(""),
        user_id=user_id or user_id_var.get(""),
        scene=scene, agent_code=agent_code, model_name=model_name,
        input_text=input_text, output_text=output_text, sql_text=sql_text,
        prompt_tokens=prompt_tokens, completion_tokens=completion_tokens,
        total_tokens=total_tokens, latency_ms=latency_ms,
        status=status, error_msg=error_msg, extra=extra or {},
    ))


# ------------------------------------------------------------
# Prompt
# ------------------------------------------------------------
def _prompt_fingerprint(db: Session) -> tuple:
    rows = db.execute(
        select(AiPrompt.code, AiPrompt.version, AiPrompt.update_time, AiPrompt.enabled)
        .where(AiPrompt.deleted == 0).order_by(AiPrompt.code)
    ).all()
    return tuple((r[0], r[1], str(r[2]), r[3]) for r in rows)


def get_prompt_manager(db: Session):
    """获取模板管理器（ai_prompt 启用行覆盖内置模板，按指纹缓存）。"""
    from prompts import PromptManager

    fp = _prompt_fingerprint(db)
    with _lock:
        if _prompt_cache["fp"] != fp:
            rows = db.execute(
                select(AiPrompt.code, AiPrompt.content)
                .where(AiPrompt.deleted == 0, AiPrompt.enabled == 1)
            ).all()
            _prompt_cache["manager"] = PromptManager(overrides={r[0]: r[1] for r in rows})
            _prompt_cache["fp"] = fp
        return _prompt_cache["manager"]


# ------------------------------------------------------------
# RAG / Reranker
# ------------------------------------------------------------
def get_reranker(llm):
    from reranker import create_reranker

    return create_reranker(get_settings().reranker_provider, llm=llm)


def get_rag_pipeline(db: Session, model_config_id: Optional[int] = None,
                     embedding_config_id: Optional[int] = None):
    """装配 RAG 流水线（LLM/Embedder 缓存复用，流水线对象本身轻量）。"""
    from rag.pipeline import RAGPipeline

    llm = get_llm(db, model_config_id)
    embedder = get_embedder(db, embedding_config_id)
    return RAGPipeline(llm, embedder, get_vectorstore(),
                       get_reranker(llm), get_prompt_manager(db))


# ------------------------------------------------------------
# Agent 装配（缓存保留 MemorySaver 检查点）
# ------------------------------------------------------------
def _agents_fingerprint(db: Session) -> str:
    """Agent 装配指纹：配置/工具/模板/模型任一变化即重建。"""
    settings = get_settings()
    agents = db.execute(
        select(AiAgent.id, AiAgent.code, AiAgent.update_time, AiAgent.model_config_id,
               AiAgent.tool_whitelist, AiAgent.max_steps, AiAgent.require_confirmation,
               AiAgent.system_prompt, AiAgent.enabled)
        .where(AiAgent.deleted == 0).order_by(AiAgent.id)
    ).all()
    tools = db.execute(
        select(AiAgentTool.agent_id, AiAgentTool.tool_name, AiAgentTool.risk_level,
               AiAgentTool.requires_confirmation, AiAgentTool.permission_code,
               AiAgentTool.enabled, AiAgentTool.update_time)
        .where(AiAgentTool.deleted == 0).order_by(AiAgentTool.id)
    ).all()
    models = db.execute(
        select(AiModelConfig.id, AiModelConfig.update_time)
        .where(AiModelConfig.deleted == 0).order_by(AiModelConfig.id)
    ).all()
    embeddings = db.execute(
        select(AiEmbeddingConfig.id, AiEmbeddingConfig.update_time)
        .where(AiEmbeddingConfig.deleted == 0).order_by(AiEmbeddingConfig.id)
    ).all()
    payload = {
        "agents": [list(map(str, r)) for r in agents],
        "tools": [list(map(str, r)) for r in tools],
        "models": [list(map(str, r)) for r in models],
        "embeddings": [list(map(str, r)) for r in embeddings],
        "prompts": _prompt_fingerprint(db),
        "env": [settings.vector_store, settings.embedding_dim,
                settings.reranker_provider, settings.ask_data_max_rows,
                settings.ask_data_timeout_seconds,
                sorted(settings.ask_data_allowed_tables or []),
                json.dumps(settings.ask_data_allowed_columns or {}, sort_keys=True)],
    }
    return hashlib.sha256(
        json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")).hexdigest()


def _build_agents(db: Session):
    """按 ai_agent / ai_agent_tool 行装配 Agent 注册表。"""
    from agents import (
        AgentRegistry, DataAgent, KnowledgeAgent, ReportAgent, SQLAgent,
        build_tool_registry,
    )
    from rag.pipeline import RAGPipeline

    settings = get_settings()
    prompts = get_prompt_manager(db)
    recorder = get_recorder()
    doris = get_doris()
    default_llm = get_llm(db)
    embedder = get_embedder(db)
    rag_pipeline = RAGPipeline(default_llm, embedder, get_vectorstore(),
                               get_reranker(default_llm), prompts)

    agent_rows = db.execute(
        select(AiAgent).where(AiAgent.deleted == 0, AiAgent.enabled == 1)
        .order_by(AiAgent.id)
    ).scalars().all()
    tool_rows = db.execute(
        select(AiAgentTool).where(AiAgentTool.deleted == 0, AiAgentTool.enabled == 1)
    ).scalars().all()
    tools_by_agent: dict = {}
    for tool in tool_rows:
        tools_by_agent.setdefault(tool.agent_id, []).append(tool)

    classes = {"data": DataAgent, "sql": SQLAgent,
               "knowledge": KnowledgeAgent, "report": ReportAgent}
    registry = AgentRegistry()
    for row in agent_rows:
        cls = classes.get(row.code)
        if cls is None:
            logger.warning("未知 Agent 编码，跳过装配: %s", row.code)
            continue
        llm = get_llm(db, row.model_config_id) if row.model_config_id else default_llm
        tools = build_tool_registry(
            llm, rag_pipeline, doris, prompts,
            allowed_tables=settings.ask_data_allowed_tables,
            allowed_columns=settings.ask_data_allowed_columns,
            max_rows=settings.ask_data_max_rows,
            timeout_seconds=settings.ask_data_timeout_seconds)
        # 按 ai_agent_tool 行覆盖工具风险级别/确认标记/权限编码
        for tool_row in tools_by_agent.get(row.id, []):
            try:
                spec = tools.get(tool_row.tool_name)
            except Exception:
                logger.warning("Agent %s 白名单工具未注册: %s", row.code, tool_row.tool_name)
                continue
            spec.risk_level = tool_row.risk_level
            spec.requires_confirmation = bool(tool_row.requires_confirmation)
            if tool_row.permission_code:
                spec.permission_code = tool_row.permission_code
            if tool_row.tool_desc:
                spec.description = tool_row.tool_desc
        kwargs = {
            "recorder": recorder,
            "max_steps": row.max_steps,
            "require_confirmation": bool(row.require_confirmation),
            "system_prompt": row.system_prompt,
        }
        if cls in (DataAgent, KnowledgeAgent, SQLAgent):
            kwargs["prompt_manager"] = prompts
        if cls is SQLAgent:
            kwargs.update(
                max_rows=settings.ask_data_max_rows,
                timeout_seconds=settings.ask_data_timeout_seconds,
                allowed_tables=settings.ask_data_allowed_tables,
                allowed_columns=settings.ask_data_allowed_columns)
        registry.register(cls(llm, tools, list(row.tool_whitelist or []), **kwargs))
    return registry


def get_agent_registry(db: Session):
    """获取 Agent 注册表（指纹不变时复用实例，保留 MemorySaver 检查点）。"""
    fp = _agents_fingerprint(db)
    with _lock:
        if _registry_cache["fp"] != fp or _registry_cache["registry"] is None:
            _registry_cache["registry"] = _build_agents(db)
            _registry_cache["fp"] = fp
        return _registry_cache["registry"]


def get_agent(db: Session, code: str):
    """按编码获取 Agent，不存在/停用抛 40400。"""
    from agents import AgentNotFoundError

    registry = get_agent_registry(db)
    try:
        return registry.get(code)
    except AgentNotFoundError:
        raise BizError(CODE_NOT_FOUND, f"Agent 不存在或未启用: {code}")


def touch_update_time(obj) -> None:
    """刷新 update_time（写操作公共动作）。"""
    obj.update_time = datetime.now(timezone.utc)