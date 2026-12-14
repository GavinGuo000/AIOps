"""模型与版本业务逻辑：CRUD/版本登记/阶段流转 + MLflow Registry 透传。

ml_model/ml_model_version 为平台权威元数据；MLflow Model Registry 用于
实验追踪侧的同步视图（不可达时阶段流转仅更新平台库并记录告警日志）。
"""

from __future__ import annotations

import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ml_platform.registry import ModelRegistry

from ..core.response import ApiError
from ..models.ml import MlModel, MlModelVersion

logger = logging.getLogger(__name__)

# 平台阶段（大写）→ MLflow 阶段（首字母大写）
_STAGE_MLFLOW = {"NONE": "None", "STAGING": "Staging", "PRODUCTION": "Production", "ARCHIVED": "Archived"}


def get_model(db: Session, model_id: int) -> MlModel:
    model = db.get(MlModel, model_id)
    if model is None or model.deleted:
        raise ApiError(40400, f"模型不存在: {model_id}")
    return model


def get_version(db: Session, version_id: int) -> MlModelVersion:
    mv = db.get(MlModelVersion, version_id)
    if mv is None or mv.deleted:
        raise ApiError(40400, f"模型版本不存在: {version_id}")
    return mv


def find_model_by_name(db: Session, name: str) -> MlModel:
    model = db.scalars(select(MlModel).where(MlModel.name == name, MlModel.deleted == 0)).first()
    if model is None:
        raise ApiError(40400, f"模型不存在: {name}")
    return model


def resolve_version(db: Session, model: MlModel, version: str | None = None) -> MlModelVersion:
    """解析模型版本：指定版本号精确匹配；缺省取 PRODUCTION 版本，否则最新版本。"""
    stmt = select(MlModelVersion).where(
        MlModelVersion.model_id == model.id, MlModelVersion.deleted == 0
    )
    if version:
        stmt = stmt.where(MlModelVersion.version == version)
        mv = db.scalars(stmt).first()
        if mv is None:
            raise ApiError(40400, f"模型版本不存在: {model.name}/{version}")
        return mv
    prod = db.scalars(stmt.where(MlModelVersion.stage == "PRODUCTION").order_by(MlModelVersion.id.desc())).first()
    if prod is not None:
        return prod
    mv = db.scalars(stmt.order_by(MlModelVersion.id.desc())).first()
    if mv is None:
        raise ApiError(40400, f"模型暂无版本: {model.name}")
    return mv


def _check_name(db: Session, name: str, exclude_id: int | None = None) -> None:
    stmt = select(MlModel).where(MlModel.name == name, MlModel.deleted == 0)
    if exclude_id is not None:
        stmt = stmt.where(MlModel.id != exclude_id)
    if db.scalars(stmt).first() is not None:
        raise ApiError(40000, f"模型名称已存在: {name}")


def list_models(db: Session, page_no: int, size: int, name: str | None = None,
                framework: str | None = None, task_type: str | None = None) -> tuple[list[dict], int]:
    stmt = select(MlModel).where(MlModel.deleted == 0)
    if name:
        stmt = stmt.where(MlModel.name.like(f"%{name}%"))
    if framework:
        stmt = stmt.where(MlModel.framework == framework)
    if task_type:
        stmt = stmt.where(MlModel.task_type == task_type)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(MlModel.id.desc()).offset((page_no - 1) * size).limit(size)).all()
    return [r.to_dict() for r in rows], total


def create_model(db: Session, payload, username: str) -> MlModel:
    _check_name(db, payload.name)
    model = MlModel(
        name=payload.name,
        description=payload.description,
        algorithm=payload.algorithm,
        framework=payload.framework,
        task_type=payload.task_type,
        status="ACTIVE",
        tags=payload.tags,
        create_by=username,
        update_by=username,
    )
    db.add(model)
    db.commit()
    db.refresh(model)
    return model


def update_model(db: Session, model_id: int, payload, username: str) -> MlModel:
    model = get_model(db, model_id)
    data = payload.model_dump(exclude_unset=True, by_alias=False)
    if "name" in data and data["name"] != model.name:
        _check_name(db, data["name"], exclude_id=model.id)
    for key, value in data.items():
        setattr(model, key, value)
    model.update_by = username
    db.commit()
    db.refresh(model)
    return model


def delete_model(db: Session, model_id: int, username: str) -> None:
    model = get_model(db, model_id)
    model.deleted = 1
    model.update_by = username
    db.commit()


def list_versions(db: Session, model_id: int) -> list[dict]:
    get_model(db, model_id)
    rows = db.scalars(
        select(MlModelVersion)
        .where(MlModelVersion.model_id == model_id, MlModelVersion.deleted == 0)
        .order_by(MlModelVersion.id)
    ).all()
    return [r.to_dict() for r in rows]


def create_version(db: Session, model_id: int, payload, username: str) -> MlModelVersion:
    """手工登记模型版本（版本号缺省自动 v{n}）。"""
    model = get_model(db, model_id)
    version = payload.version
    if version:
        exists = db.scalars(
            select(MlModelVersion).where(
                MlModelVersion.model_id == model_id,
                MlModelVersion.version == version,
                MlModelVersion.deleted == 0,
            )
        ).first()
        if exists is not None:
            raise ApiError(40000, f"模型版本已存在: {model.name}/{version}")
    else:
        count = db.scalar(
            select(func.count(MlModelVersion.id)).where(
                MlModelVersion.model_id == model_id, MlModelVersion.deleted == 0
            )
        ) or 0
        version = f"v{count + 1}"
    mv = MlModelVersion(
        model_id=model_id,
        version=version,
        mlflow_model_name=payload.mlflow_model_name,
        mlflow_model_version=payload.mlflow_model_version,
        mlflow_run_id=payload.mlflow_run_id,
        model_path=payload.model_path,
        metrics=payload.metrics,
        params=payload.params,
        stage="NONE",
        description=payload.description,
        create_by=username,
        update_by=username,
    )
    db.add(mv)
    model.latest_version = version
    model.update_by = username
    db.commit()
    db.refresh(mv)
    return mv


def set_stage(db: Session, version_id: int, stage: str, username: str) -> MlModelVersion:
    """阶段流转（平台库为准；MLflow 可达时同步，失败仅告警）。"""
    mv = get_version(db, version_id)
    normalized = stage.upper()
    if normalized not in _STAGE_MLFLOW:
        raise ApiError(40000, f"非法阶段: {stage}（允许 NONE/STAGING/PRODUCTION/ARCHIVED）")
    mv.stage = normalized
    mv.update_by = username
    db.commit()
    db.refresh(mv)
    if mv.mlflow_model_name and mv.mlflow_model_version:
        try:
            ModelRegistry().set_stage(mv.mlflow_model_name, mv.mlflow_model_version, _STAGE_MLFLOW[normalized])
        except Exception as exc:
            logger.warning("MLflow 阶段同步失败（平台库已更新）: %s/%s %s",
                           mv.mlflow_model_name, mv.mlflow_model_version, exc)
    return mv


# ---------- MLflow Model Registry 透传 ----------

def registry_list() -> list[dict]:
    return ModelRegistry().list_registered_models()


def registry_versions(name: str) -> list[dict]:
    return ModelRegistry().list_versions(name)


def registry_set_stage(name: str, version: str, stage: str) -> dict:
    normalized = stage.upper()
    if normalized not in _STAGE_MLFLOW:
        raise ApiError(40000, f"非法阶段: {stage}")
    return ModelRegistry().set_stage(name, version, _STAGE_MLFLOW[normalized])