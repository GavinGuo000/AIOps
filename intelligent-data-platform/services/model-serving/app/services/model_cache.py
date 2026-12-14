"""模型加载缓存：LRU 缓存 Predictor + 已加载模型登记。

解析规则：modelId 或 modelName 定位模型；modelVersion 可选，
缺省优先 PRODUCTION 阶段版本，否则最新版本；版本无产物路径 → 40400。
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from functools import lru_cache

from sqlalchemy import select
from sqlalchemy.orm import Session

from ml_platform.inference import load_predictor

from ..core.config import settings
from ..core.response import ApiError
from ..models.ml import MlModel, MlModelVersion

logger = logging.getLogger(__name__)

# 已加载模型登记（key → 元信息），供 GET /models 展示
_loaded: dict[str, dict] = {}


@lru_cache(maxsize=settings.model_cache_size)
def _load_cached(key: str, path: str):
    """按 (版本ID, 路径) 缓存加载 Predictor（真实加载，失败抛 ModelLoadError）。"""
    logger.info("加载模型: key=%s path=%s", key, path)
    return load_predictor(path)


def resolve_model_version(db: Session, model_id: int | None = None,
                          model_name: str | None = None,
                          model_version: str | None = None) -> tuple[MlModel, MlModelVersion]:
    """定位模型与版本（含阶段优先解析）。"""
    if model_id is not None:
        model = db.get(MlModel, model_id)
        if model is None or model.deleted:
            raise ApiError(40400, f"模型不存在: {model_id}")
    elif model_name:
        model = db.scalars(
            select(MlModel).where(MlModel.name == model_name, MlModel.deleted == 0)
        ).first()
        if model is None:
            raise ApiError(40400, f"模型不存在: {model_name}")
    else:
        raise ApiError(40000, "必须提供 modelId 或 modelName")

    stmt = select(MlModelVersion).where(
        MlModelVersion.model_id == model.id, MlModelVersion.deleted == 0
    )
    if model_version:
        mv = db.scalars(stmt.where(MlModelVersion.version == model_version)).first()
        if mv is None:
            raise ApiError(40400, f"模型版本不存在: {model.name}/{model_version}")
    else:
        mv = db.scalars(
            stmt.where(MlModelVersion.stage == "PRODUCTION").order_by(MlModelVersion.id.desc())
        ).first()
        if mv is None:
            mv = db.scalars(stmt.order_by(MlModelVersion.id.desc())).first()
        if mv is None:
            raise ApiError(40400, f"模型暂无版本: {model.name}")
    if not mv.model_path:
        raise ApiError(40400, f"模型版本无产物路径: {model.name}/{mv.version}")
    return model, mv


def get_predictor(db: Session, model_id: int | None = None, model_name: str | None = None,
                  model_version: str | None = None):
    """取（缓存的）Predictor 并登记加载信息。"""
    model, mv = resolve_model_version(db, model_id, model_name, model_version)
    key = f"{mv.id}:{mv.model_path}"
    predictor = _load_cached(key, mv.model_path)
    _loaded[key] = {
        "modelId": model.id,
        "modelName": model.name,
        "modelVersion": mv.version,
        "modelPath": mv.model_path,
        "taskType": predictor.task_type,
        "framework": predictor.framework,
        "loadedAt": datetime.now(timezone.utc).isoformat(),
    }
    return predictor, model, mv


def loaded_models() -> list[dict]:
    """当前已加载模型列表。"""
    return list(_loaded.values())


def cache_info() -> dict:
    """LRU 缓存统计。"""
    info = _load_cached.cache_info()
    return {"hits": info.hits, "misses": info.misses, "currsize": info.currsize, "maxsize": info.maxsize}