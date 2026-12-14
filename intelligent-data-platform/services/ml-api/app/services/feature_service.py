"""特征工程业务逻辑：CRUD/拟合/统计/版本。

fit 链路：加载关联数据集 → build_feature_pipeline → 仅用数据拟合 →
保存 feature_dir/{id}/v{n}.joblib（历史版本保留）→ 更新版本/产物路径/统计。
"""

from __future__ import annotations

import logging
import os

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ml_platform.features import (
    build_feature_pipeline,
    feature_stats,
    list_pipeline_versions,
    save_pipeline,
    transform_with_pipeline,
)

from ..core.config import settings
from ..core.response import ApiError
from ..models.ml import MlFeature
from . import dataset_service

logger = logging.getLogger(__name__)


def get_feature(db: Session, feature_id: int) -> MlFeature:
    """按 ID 取未删除特征定义，不存在抛 40400。"""
    feat = db.get(MlFeature, feature_id)
    if feat is None or feat.deleted:
        raise ApiError(40400, f"特征工程不存在: {feature_id}")
    return feat


def _check_name(db: Session, name: str, exclude_id: int | None = None) -> None:
    stmt = select(MlFeature).where(MlFeature.name == name, MlFeature.deleted == 0)
    if exclude_id is not None:
        stmt = stmt.where(MlFeature.id != exclude_id)
    if db.scalars(stmt).first() is not None:
        raise ApiError(40000, f"特征名称已存在: {name}")


def list_features(db: Session, page_no: int, size: int, name: str | None = None,
                  dataset_id: int | None = None) -> tuple[list[dict], int]:
    stmt = select(MlFeature).where(MlFeature.deleted == 0)
    if name:
        stmt = stmt.where(MlFeature.name.like(f"%{name}%"))
    if dataset_id is not None:
        stmt = stmt.where(MlFeature.dataset_id == dataset_id)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(MlFeature.id.desc()).offset((page_no - 1) * size).limit(size)).all()
    return [r.to_dict() for r in rows], total


def create_feature(db: Session, payload, username: str) -> MlFeature:
    _check_name(db, payload.name)
    if payload.dataset_id is not None:
        dataset_service.get_dataset(db, payload.dataset_id)
    feat = MlFeature(
        name=payload.name,
        description=payload.description,
        dataset_id=payload.dataset_id,
        target_column=payload.target_column,
        feature_columns=payload.feature_columns,
        pipeline_config=payload.pipeline_config,
        status="DRAFT",
        create_by=username,
        update_by=username,
    )
    db.add(feat)
    db.commit()
    db.refresh(feat)
    return feat


def update_feature(db: Session, feature_id: int, payload, username: str) -> MlFeature:
    feat = get_feature(db, feature_id)
    data = payload.model_dump(exclude_unset=True, by_alias=False)
    if "name" in data and data["name"] != feat.name:
        _check_name(db, data["name"], exclude_id=feat.id)
    if "dataset_id" in data and data["dataset_id"] is not None:
        dataset_service.get_dataset(db, data["dataset_id"])
    for key, value in data.items():
        setattr(feat, key, value)
    feat.update_by = username
    db.commit()
    db.refresh(feat)
    return feat


def delete_feature(db: Session, feature_id: int, username: str) -> None:
    feat = get_feature(db, feature_id)
    feat.deleted = 1
    feat.update_by = username
    db.commit()


def fit_feature(db: Session, feature_id: int, username: str) -> MlFeature:
    """拟合并保存特征 Pipeline（版本号递增，历史 joblib 保留）。"""
    feat = get_feature(db, feature_id)
    if feat.dataset_id is None:
        raise ApiError(40000, "特征工程未关联数据集，无法拟合")
    ds = dataset_service.get_dataset(db, feat.dataset_id)
    try:
        df = dataset_service.load_df(db, ds)
        pipeline = build_feature_pipeline(
            feat.pipeline_config,
            df=df,
            feature_columns=feat.feature_columns,
            target_column=feat.target_column,
        )
        cols = feat.feature_columns or [str(c) for c in df.columns if c != feat.target_column]
        cols = [c for c in cols if c != feat.target_column]
        pipeline.fit(df[cols])
        transformed = transform_with_pipeline(pipeline, df[cols])
        stats = feature_stats(transformed)
        version = feat.version + 1
        path = os.path.join(settings.feature_dir, str(feat.id), f"v{version}.joblib")
        save_pipeline(pipeline, path, metadata={
            "version": version,
            "config": feat.pipeline_config,
            "featureColumns": cols,
            "targetColumn": feat.target_column,
            "datasetId": feat.dataset_id,
        })
    except ApiError:
        raise
    except Exception as exc:
        feat.status = "ERROR"
        feat.update_by = username
        db.commit()
        raise ApiError(40000, f"特征拟合失败: {exc}") from exc
    feat.version = version
    feat.artifact_path = path
    feat.stats_json = stats
    feat.status = "FITTED"
    feat.update_by = username
    db.commit()
    db.refresh(feat)
    return feat


def stats_feature(db: Session, feature_id: int) -> dict:
    """特征统计（优先缓存；未拟合时基于原始数据实时计算）。"""
    feat = get_feature(db, feature_id)
    if feat.stats_json:
        return feat.stats_json
    if feat.dataset_id is None:
        raise ApiError(40000, "特征工程未关联数据集，无法统计")
    ds = dataset_service.get_dataset(db, feat.dataset_id)
    df = dataset_service.load_df(db, ds)
    cols = feat.feature_columns or [str(c) for c in df.columns if c != feat.target_column]
    return feature_stats(df, cols)


def list_versions(feature_id: int) -> list[dict]:
    """特征产物版本列表（扫描 feature_dir/{id} 目录）。"""
    directory = os.path.join(settings.feature_dir, str(feature_id))
    return list_pipeline_versions(directory)