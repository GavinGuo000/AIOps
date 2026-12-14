"""LLM 模型配置服务：CRUD + 连通性测试 + 直连对话。

写操作后清空装配缓存（assembly.invalidate），保证下次调用按新配置构建。
密钥只存环境变量名（api_key_env），任何接口不接收/返回真实密钥。
"""
from __future__ import annotations

import time
from typing import Optional

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.response import BizError, CODE_SERVICE_UNAVAILABLE
from app.models.ai import AiModelConfig, to_dict
from app.schemas.model import ModelChatRequest, ModelConfigCreate, ModelConfigUpdate
from app.services import assembly
from app.services.common import apply_update, check_unique, get_or_404, paginate, soft_delete


def _clear_other_defaults(db: Session, keep_id: Optional[int]) -> None:
    """默认模型唯一：清除其他行的 is_default 标记。"""
    stmt = update(AiModelConfig).where(
        AiModelConfig.deleted == 0, AiModelConfig.is_default == 1)
    if keep_id is not None:
        stmt = stmt.where(AiModelConfig.id != keep_id)
    db.execute(stmt.values(is_default=0))


def list_models(db: Session, page: int, size: int, keyword: str = "") -> tuple:
    """分页列表（名称/模型名模糊搜索）。"""
    stmt = select(AiModelConfig).where(AiModelConfig.deleted == 0)
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(AiModelConfig.name.ilike(like) | AiModelConfig.model_name.ilike(like))
    stmt = stmt.order_by(AiModelConfig.is_default.desc(), AiModelConfig.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


def get_model(db: Session, config_id: int) -> dict:
    return to_dict(get_or_404(db, AiModelConfig, config_id, "模型配置"))


def create_model(db: Session, data: ModelConfigCreate, user_id: str) -> dict:
    check_unique(db, AiModelConfig, "name", data.name, label="模型配置名称")
    row = AiModelConfig(**data.model_dump())
    row.create_by = user_id
    row.update_by = user_id
    db.add(row)
    db.flush()
    if row.is_default == 1:
        _clear_other_defaults(db, row.id)
    db.commit()
    db.refresh(row)
    assembly.invalidate()
    return to_dict(row)


def update_model(db: Session, config_id: int, data: ModelConfigUpdate, user_id: str) -> dict:
    row = get_or_404(db, AiModelConfig, config_id, "模型配置")
    if data.name is not None:
        check_unique(db, AiModelConfig, "name", data.name, exclude_id=config_id,
                     label="模型配置名称")
    apply_update(row, data.model_dump(), user_id)
    if row.is_default == 1:
        _clear_other_defaults(db, row.id)
    db.commit()
    db.refresh(row)
    assembly.invalidate()
    return to_dict(row)


def delete_model(db: Session, config_id: int, user_id: str) -> None:
    row = get_or_404(db, AiModelConfig, config_id, "模型配置")
    soft_delete(row, user_id)
    db.commit()
    assembly.invalidate()


def test_model(db: Session, config_id: int, user_id: str) -> dict:
    """连通性测试：不可达记录 FAILED 审计并抛 50300。"""
    row = get_or_404(db, AiModelConfig, config_id, "模型配置")
    llm = assembly.get_llm(db, config_id)
    start = time.perf_counter()
    healthy = llm.health_check()
    latency_ms = int((time.perf_counter() - start) * 1000)
    assembly.record_execution(
        scene="model_test", user_id=user_id, model_name=row.model_name,
        input_text=f"health_check {row.provider}/{row.model_name}",
        output_text="healthy" if healthy else "unreachable",
        latency_ms=latency_ms,
        status="SUCCESS" if healthy else "FAILED",
        error_msg="" if healthy else "模型服务不可达")
    if not healthy:
        raise BizError(CODE_SERVICE_UNAVAILABLE,
                       f"模型服务不可达: {row.provider}/{row.model_name}")
    return {"healthy": True, "provider": row.provider,
            "model": row.model_name, "latency_ms": latency_ms}


def chat(db: Session, config_id: int, req: ModelChatRequest, user_id: str) -> dict:
    """模型直连对话（调试/验证），执行落审计日志。"""
    from llm.base import ChatMessage

    row = get_or_404(db, AiModelConfig, config_id, "模型配置")
    llm = assembly.get_llm(db, config_id)
    messages = [ChatMessage(role=m.role, content=m.content) for m in req.messages]
    input_text = next((m.content for m in reversed(req.messages) if m.role == "user"),
                      req.messages[-1].content)
    start = time.perf_counter()
    try:
        result = llm.chat(messages, temperature=req.temperature, max_tokens=req.max_tokens)
    except Exception as exc:
        assembly.record_execution(
            scene="chat", user_id=user_id, model_name=row.model_name,
            input_text=input_text, status="FAILED",
            error_msg=f"{type(exc).__name__}: {exc}",
            latency_ms=int((time.perf_counter() - start) * 1000))
        raise
    assembly.record_execution(
        scene="chat", user_id=user_id, model_name=result.model,
        input_text=input_text, output_text=result.content,
        prompt_tokens=result.prompt_tokens, completion_tokens=result.completion_tokens,
        total_tokens=result.total_tokens, latency_ms=result.latency_ms)
    return {
        "content": result.content, "model": result.model, "provider": result.provider,
        "prompt_tokens": result.prompt_tokens, "completion_tokens": result.completion_tokens,
        "total_tokens": result.total_tokens, "latency_ms": result.latency_ms,
        "finish_reason": result.finish_reason,
    }