"""Embedding 配置服务：CRUD + 批量向量化 + 向量维度校验。

维度约束：ai_document_chunk.embedding 为 vector(EMBEDDING_DIM)，
配置 dim 必须与之一致（更换维度需重建向量列并全量重建向量）。
"""
from __future__ import annotations

from typing import Optional

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.response import BizError, CODE_BAD_REQUEST
from app.models.ai import AiEmbeddingConfig, to_dict
from app.schemas.embedding import (
    EmbeddingConfigCreate, EmbeddingConfigUpdate, EmbedRequest, ValidateVectorRequest,
)
from app.services import assembly
from app.services.common import apply_update, check_unique, get_or_404, paginate, soft_delete


def _check_dim(dim: int) -> None:
    """配置维度必须与向量列维度一致。"""
    expected = get_settings().embedding_dim
    if dim != expected:
        raise BizError(
            CODE_BAD_REQUEST,
            f"Embedding 维度 {dim} 与 EMBEDDING_DIM={expected} 不一致；"
            "更换维度需重建向量列并全量重建向量")


def _clear_other_defaults(db: Session, keep_id: Optional[int]) -> None:
    stmt = update(AiEmbeddingConfig).where(
        AiEmbeddingConfig.deleted == 0, AiEmbeddingConfig.is_default == 1)
    if keep_id is not None:
        stmt = stmt.where(AiEmbeddingConfig.id != keep_id)
    db.execute(stmt.values(is_default=0))


def list_configs(db: Session, page: int, size: int, keyword: str = "") -> tuple:
    stmt = select(AiEmbeddingConfig).where(AiEmbeddingConfig.deleted == 0)
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(AiEmbeddingConfig.name.ilike(like)
                          | AiEmbeddingConfig.model_name.ilike(like))
    stmt = stmt.order_by(AiEmbeddingConfig.is_default.desc(), AiEmbeddingConfig.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


def get_config(db: Session, config_id: int) -> dict:
    return to_dict(get_or_404(db, AiEmbeddingConfig, config_id, "Embedding 配置"))


def create_config(db: Session, data: EmbeddingConfigCreate, user_id: str) -> dict:
    check_unique(db, AiEmbeddingConfig, "name", data.name, label="Embedding 配置名称")
    _check_dim(data.dim)
    row = AiEmbeddingConfig(**data.model_dump())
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


def update_config(db: Session, config_id: int, data: EmbeddingConfigUpdate,
                  user_id: str) -> dict:
    row = get_or_404(db, AiEmbeddingConfig, config_id, "Embedding 配置")
    if data.name is not None:
        check_unique(db, AiEmbeddingConfig, "name", data.name, exclude_id=config_id,
                     label="Embedding 配置名称")
    if data.dim is not None:
        _check_dim(data.dim)
    apply_update(row, data.model_dump(), user_id)
    if row.is_default == 1:
        _clear_other_defaults(db, row.id)
    db.commit()
    db.refresh(row)
    assembly.invalidate()
    return to_dict(row)


def delete_config(db: Session, config_id: int, user_id: str) -> None:
    row = get_or_404(db, AiEmbeddingConfig, config_id, "Embedding 配置")
    soft_delete(row, user_id)
    db.commit()
    assembly.invalidate()


def embed(db: Session, req: EmbedRequest, user_id: str) -> dict:
    """批量文本向量化（含模型/版本元信息），执行落审计日志。"""
    embedder = assembly.get_embedder(db, req.config_id)
    try:
        result = embedder.embed_with_info(req.texts)
    except Exception as exc:
        assembly.record_execution(
            scene="embedding", user_id=user_id, model_name=embedder.model,
            input_text=f"{len(req.texts)} 条文本", status="FAILED",
            error_msg=f"{type(exc).__name__}: {exc}")
        raise
    assembly.record_execution(
        scene="embedding", user_id=user_id, model_name=result.model,
        input_text=f"{len(req.texts)} 条文本",
        output_text=f"{len(result.vectors)} 条向量 dim={result.dim}",
        latency_ms=result.latency_ms,
        extra={"provider": result.provider, "version": result.version,
               "dim": result.dim, "count": len(result.vectors)})
    return {
        "vectors": result.vectors, "model": result.model, "provider": result.provider,
        "version": result.version, "dim": result.dim,
        "count": len(result.vectors), "latency_ms": result.latency_ms,
    }


def validate_vector(db: Session, req: ValidateVectorRequest, user_id: str) -> dict:
    """校验外部向量维度是否匹配当前 Embedding 配置。"""
    embedder = assembly.get_embedder(db, req.config_id)
    valid = embedder.validate_vector(req.vector)
    return {"valid": valid, "expected_dim": embedder.dim,
            "actual_dim": len(req.vector), "model": embedder.model}