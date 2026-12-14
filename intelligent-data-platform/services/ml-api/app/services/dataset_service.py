"""数据集业务逻辑：CRUD/上传/刷新/版本/预览/统计/划分。

数据来源统一走 ml_platform.datasets.load_dataset（CSV/PARQUET/ICEBERG/DORIS），
统计与预览为真实计算结果；来源不可达时抛库异常由全局处理器映射错误码。
"""

from __future__ import annotations

import logging
import os
import uuid
from datetime import datetime, timezone

from fastapi import UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ml_platform.datasets import dataset_stats, load_dataset, preview, split_dataset

from ..core.config import settings
from ..core.response import ApiError
from ..models.ml import MlDataset, MlDatasetVersion

logger = logging.getLogger(__name__)


def get_dataset(db: Session, dataset_id: int) -> MlDataset:
    """按 ID 取未删除数据集，不存在抛 40400。"""
    ds = db.get(MlDataset, dataset_id)
    if ds is None or ds.deleted:
        raise ApiError(40400, f"数据集不存在: {dataset_id}")
    return ds


def _check_name(db: Session, name: str, exclude_id: int | None = None) -> None:
    """名称唯一性校验（未删除记录内）。"""
    stmt = select(MlDataset).where(MlDataset.name == name, MlDataset.deleted == 0)
    if exclude_id is not None:
        stmt = stmt.where(MlDataset.id != exclude_id)
    if db.scalars(stmt).first() is not None:
        raise ApiError(40000, f"数据集名称已存在: {name}")


def resolve_source(db: Session, dataset: MlDataset, version: str | None = None) -> dict:
    """解析加载来源：指定版本用版本快照；有物化文件用文件；否则用来源配置。"""
    storage_path = dataset.storage_path
    source_config = dataset.source_config
    file_format = dataset.file_format
    if version:
        row = db.scalars(
            select(MlDatasetVersion).where(
                MlDatasetVersion.dataset_id == dataset.id,
                MlDatasetVersion.version == version,
                MlDatasetVersion.deleted == 0,
            )
        ).first()
        if row is None:
            raise ApiError(40400, f"数据集版本不存在: {dataset.id}/{version}")
        storage_path = row.storage_path or storage_path
        source_config = row.source_config or source_config
    if storage_path:
        fmt = (file_format or os.path.splitext(storage_path)[1].lstrip(".")).lower()
        if fmt not in ("csv", "parquet"):
            raise ApiError(40000, f"不支持的文件格式: {fmt}（仅 csv/parquet）")
        return {"source_type": fmt.upper(), "source_config": {"path": storage_path}}
    return {"source_type": dataset.source_type, "source_config": source_config or {}}


def load_df(db: Session, dataset: MlDataset, version: str | None = None, limit: int | None = None):
    """加载数据集为 DataFrame（真实读取，失败抛库异常）。"""
    src = resolve_source(db, dataset, version)
    return load_dataset(src["source_type"], src["source_config"], limit=limit)


def _fill_stats(dataset: MlDataset, df) -> dict:
    """用真实统计结果填充数据集元数据。"""
    stats = dataset_stats(df)
    dataset.row_count = stats["rowCount"]
    dataset.column_count = stats["columnCount"]
    dataset.schema_json = [{"name": c["name"], "dtype": c["dtype"]} for c in stats["columns"]]
    dataset.stats_json = stats
    return stats


def _next_version(db: Session, dataset_id: int) -> str:
    """计算下一个版本号 v{n}。"""
    count = db.scalar(
        select(func.count(MlDatasetVersion.id)).where(
            MlDatasetVersion.dataset_id == dataset_id, MlDatasetVersion.deleted == 0
        )
    ) or 0
    return f"v{count + 1}"


def _add_version(db: Session, dataset: MlDataset, change_log: str, username: str) -> MlDatasetVersion:
    """登记新版本快照。"""
    version = MlDatasetVersion(
        dataset_id=dataset.id,
        version=_next_version(db, dataset.id),
        storage_path=dataset.storage_path,
        source_config=dataset.source_config,
        row_count=dataset.row_count,
        column_count=dataset.column_count,
        schema_json=dataset.schema_json,
        change_log=change_log,
        create_by=username,
        update_by=username,
    )
    db.add(version)
    dataset.current_version = version.version
    return version


def list_datasets(db: Session, page_no: int, size: int, name: str | None = None,
                  source_type: str | None = None) -> tuple[list[dict], int]:
    """分页查询数据集。"""
    stmt = select(MlDataset).where(MlDataset.deleted == 0)
    if name:
        stmt = stmt.where(MlDataset.name.like(f"%{name}%"))
    if source_type:
        stmt = stmt.where(MlDataset.source_type == source_type)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(MlDataset.id.desc()).offset((page_no - 1) * size).limit(size)).all()
    return [r.to_dict() for r in rows], total


def create_dataset(db: Session, payload, username: str) -> MlDataset:
    """创建数据集；CSV/PARQUET 尝试真实加载填充统计（失败保持 INIT）。"""
    _check_name(db, payload.name)
    ds = MlDataset(
        name=payload.name,
        description=payload.description,
        source_type=payload.source_type,
        source_config=payload.source_config,
        storage_path=payload.storage_path,
        file_format=payload.file_format,
        status="INIT",
        create_by=username,
        update_by=username,
    )
    db.add(ds)
    db.flush()
    if ds.source_type in ("CSV", "PARQUET"):
        try:
            df = load_df(db, ds)
            _fill_stats(ds, df)
            ds.status = "READY"
            _add_version(db, ds, "创建时加载来源数据", username)
        except Exception as exc:
            logger.warning("数据集创建时加载失败（保持 INIT，可稍后刷新）: %s %s", ds.name, exc)
    db.commit()
    db.refresh(ds)
    return ds


def update_dataset(db: Session, dataset_id: int, payload, username: str) -> MlDataset:
    """更新数据集元数据（仅更新提供的字段）。"""
    ds = get_dataset(db, dataset_id)
    data = payload.model_dump(exclude_unset=True, by_alias=False)
    if "name" in data and data["name"] != ds.name:
        _check_name(db, data["name"], exclude_id=ds.id)
    for key, value in data.items():
        setattr(ds, key, value)
    ds.update_by = username
    db.commit()
    db.refresh(ds)
    return ds


def delete_dataset(db: Session, dataset_id: int, username: str) -> None:
    """逻辑删除数据集。"""
    ds = get_dataset(db, dataset_id)
    ds.deleted = 1
    ds.update_by = username
    db.commit()


def _save_upload(file: UploadFile) -> tuple[str, str]:
    """保存上传文件到 upload_dir/{uuid}/{filename}，返回 (路径, 格式)。"""
    filename = os.path.basename(file.filename or "data.csv")
    ext = os.path.splitext(filename)[1].lstrip(".").lower()
    if ext not in ("csv", "parquet"):
        raise ApiError(40000, f"仅支持 csv/parquet 文件: {filename}")
    target_dir = os.path.join(settings.upload_dir, uuid.uuid4().hex)
    os.makedirs(target_dir, exist_ok=True)
    target = os.path.join(target_dir, filename)
    with open(target, "wb") as fh:
        while True:
            chunk = file.file.read(1024 * 1024)
            if not chunk:
                break
            fh.write(chunk)
    return target, ext


def upload_dataset(db: Session, file: UploadFile, name: str, description: str | None,
                   username: str) -> MlDataset:
    """上传文件创建数据集（真实加载统计，失败抛 40000）。"""
    _check_name(db, name)
    path, ext = _save_upload(file)
    ds = MlDataset(
        name=name,
        description=description,
        source_type=ext.upper(),
        source_config={"path": path},
        storage_path=path,
        file_format=ext,
        status="INIT",
        create_by=username,
        update_by=username,
    )
    db.add(ds)
    db.flush()
    try:
        df = load_df(db, ds)
        _fill_stats(ds, df)
        ds.status = "READY"
        _add_version(db, ds, f"上传文件 {os.path.basename(path)}", username)
    except Exception as exc:
        db.rollback()
        raise ApiError(40000, f"上传数据加载失败: {exc}") from exc
    db.commit()
    db.refresh(ds)
    return ds


def upload_to_dataset(db: Session, dataset_id: int, file: UploadFile, username: str) -> MlDataset:
    """向已有数据集上传新文件（产生新版本）。"""
    ds = get_dataset(db, dataset_id)
    path, ext = _save_upload(file)
    ds.storage_path = path
    ds.file_format = ext
    ds.source_type = ext.upper()
    ds.source_config = {"path": path}
    try:
        df = load_df(db, ds)
        _fill_stats(ds, df)
        ds.status = "READY"
        _add_version(db, ds, f"上传文件 {os.path.basename(path)}", username)
    except Exception as exc:
        db.rollback()
        raise ApiError(40000, f"上传数据加载失败: {exc}") from exc
    ds.update_by = username
    db.commit()
    db.refresh(ds)
    return ds


def refresh_dataset(db: Session, dataset_id: int, username: str) -> MlDataset:
    """从来源重新加载（物化文件或外部来源），产生新版本。"""
    ds = get_dataset(db, dataset_id)
    try:
        df = load_df(db, ds)
        _fill_stats(ds, df)
        ds.status = "READY"
        _add_version(db, ds, "从来源刷新数据", username)
    except Exception as exc:
        ds.status = "ERROR"
        ds.update_by = username
        db.commit()
        raise ApiError(40000, f"数据集刷新失败: {exc}") from exc
    ds.update_by = username
    db.commit()
    db.refresh(ds)
    return ds


def list_versions(db: Session, dataset_id: int) -> list[dict]:
    """数据集版本列表。"""
    get_dataset(db, dataset_id)
    rows = db.scalars(
        select(MlDatasetVersion)
        .where(MlDatasetVersion.dataset_id == dataset_id, MlDatasetVersion.deleted == 0)
        .order_by(MlDatasetVersion.id)
    ).all()
    return [r.to_dict() for r in rows]


def preview_dataset(db: Session, dataset_id: int, limit: int, offset: int,
                    version: str | None = None) -> dict:
    """数据预览（真实读取）。"""
    ds = get_dataset(db, dataset_id)
    df = load_df(db, ds, version=version)
    return preview(df, limit=limit, offset=offset)


def stats_dataset(db: Session, dataset_id: int) -> dict:
    """数据统计（优先缓存，无缓存时真实计算）。"""
    ds = get_dataset(db, dataset_id)
    if ds.stats_json:
        return ds.stats_json
    df = load_df(db, ds)
    stats = _fill_stats(ds, df)
    db.commit()
    return stats


def split_dataset_api(db: Session, dataset_id: int, payload) -> dict:
    """数据集划分（真实执行，返回各段行数/列结构与样例）。"""
    ds = get_dataset(db, dataset_id)
    df = load_df(db, ds)
    splits = split_dataset(
        df,
        train_ratio=payload.train,
        val_ratio=payload.val,
        test_ratio=payload.test,
        seed=payload.seed,
        stratify_column=payload.stratify_column,
    )
    return {
        name: {
            "rowCount": int(len(frame)),
            "columns": [str(c) for c in frame.columns],
            "sample": preview(frame, limit=5)["rows"],
        }
        for name, frame in splits.items()
    }