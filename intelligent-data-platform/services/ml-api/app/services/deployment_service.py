"""模型部署业务逻辑：部署元数据 CRUD + 启动/停止/健康检查。

部署指向 model-serving 推理服务（元数据记录 + 健康探测，不做进程编排）：
start 时探测 MODEL_SERVING_BASE_URL/health，不可达 → FAILED + 50300；
可达 → RUNNING，endpoint_url 指向 model-serving predict 接口。
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.config import settings
from ..core.response import ApiError
from ..models.ml import MlModelDeployment
from . import model_service

logger = logging.getLogger(__name__)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _probe_serving_health(base_url: str) -> bool:
    """探测 model-serving /health（独立函数便于测试替换；不可达返回 False）。"""
    try:
        resp = httpx.get(f"{base_url.rstrip('/')}/health", timeout=3.0)
        if resp.status_code != 200:
            return False
        body = resp.json()
        return body.get("code") == 200
    except Exception as exc:
        logger.warning("model-serving 健康探测失败: %s %s", base_url, exc)
        return False


def get_deployment(db: Session, deployment_id: int) -> MlModelDeployment:
    dep = db.get(MlModelDeployment, deployment_id)
    if dep is None or dep.deleted:
        raise ApiError(40400, f"部署不存在: {deployment_id}")
    return dep


def _check_name(db: Session, name: str, exclude_id: int | None = None) -> None:
    stmt = select(MlModelDeployment).where(MlModelDeployment.name == name, MlModelDeployment.deleted == 0)
    if exclude_id is not None:
        stmt = stmt.where(MlModelDeployment.id != exclude_id)
    if db.scalars(stmt).first() is not None:
        raise ApiError(40000, f"部署名称已存在: {name}")


def list_deployments(db: Session, page_no: int, size: int, status: str | None = None,
                     model_id: int | None = None) -> tuple[list[dict], int]:
    stmt = select(MlModelDeployment).where(MlModelDeployment.deleted == 0)
    if status:
        stmt = stmt.where(MlModelDeployment.status == status)
    if model_id is not None:
        stmt = stmt.where(MlModelDeployment.model_id == model_id)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(MlModelDeployment.id.desc()).offset((page_no - 1) * size).limit(size)).all()
    return [r.to_dict() for r in rows], total


def create_deployment(db: Session, payload, username: str) -> MlModelDeployment:
    _check_name(db, payload.name)
    model_service.get_model(db, payload.model_id)
    version = model_service.get_version(db, payload.model_version_id)
    if version.model_id != payload.model_id:
        raise ApiError(40000, "模型版本不属于指定模型")
    dep = MlModelDeployment(
        name=payload.name,
        model_id=payload.model_id,
        model_version_id=payload.model_version_id,
        serving_type=payload.serving_type,
        status="PENDING",
        replicas=payload.replicas,
        resource_config=payload.resource_config,
        health_status="UNKNOWN",
        create_by=username,
        update_by=username,
    )
    db.add(dep)
    db.commit()
    db.refresh(dep)
    return dep


def update_deployment(db: Session, deployment_id: int, payload, username: str) -> MlModelDeployment:
    dep = get_deployment(db, deployment_id)
    data = payload.model_dump(exclude_unset=True, by_alias=False)
    if "name" in data and data["name"] != dep.name:
        _check_name(db, data["name"], exclude_id=dep.id)
    for key, value in data.items():
        setattr(dep, key, value)
    dep.update_by = username
    db.commit()
    db.refresh(dep)
    return dep


def delete_deployment(db: Session, deployment_id: int, username: str) -> None:
    dep = get_deployment(db, deployment_id)
    if dep.status == "RUNNING":
        raise ApiError(40000, "部署运行中，请先停止再删除")
    dep.deleted = 1
    dep.update_by = username
    db.commit()


def start_deployment(db: Session, deployment_id: int, username: str) -> MlModelDeployment:
    """启动部署：探测推理服务健康，不可达 → FAILED + 50300。"""
    dep = get_deployment(db, deployment_id)
    if dep.status == "RUNNING":
        raise ApiError(40000, "部署已在运行")
    model_service.get_model(db, dep.model_id)
    model_service.get_version(db, dep.model_version_id)
    base_url = settings.model_serving_base_url
    connected = _probe_serving_health(base_url)
    dep.last_health_time = _now()
    dep.update_by = username
    if not connected:
        dep.status = "FAILED"
        dep.health_status = "UNHEALTHY"
        dep.error_message = f"model-serving 不可达: {base_url}"
        db.commit()
        raise ApiError(50300, f"model-serving 不可达，部署启动失败: {base_url}")
    dep.status = "RUNNING"
    dep.health_status = "HEALTHY"
    dep.endpoint_url = f"{base_url.rstrip('/')}/api/v1/ml/inference/predict"
    dep.started_at = _now()
    dep.stopped_at = None
    dep.error_message = None
    db.commit()
    db.refresh(dep)
    return dep


def stop_deployment(db: Session, deployment_id: int, username: str) -> MlModelDeployment:
    """停止部署（元数据状态流转；推理服务为共享常驻进程）。"""
    dep = get_deployment(db, deployment_id)
    if dep.status != "RUNNING":
        raise ApiError(40000, f"仅 RUNNING 状态可停止，当前: {dep.status}")
    dep.status = "STOPPED"
    dep.health_status = "UNKNOWN"
    dep.stopped_at = _now()
    dep.update_by = username
    db.commit()
    db.refresh(dep)
    return dep


def health_deployment(db: Session, deployment_id: int) -> dict:
    """健康检查：真实探测并更新健康状态。"""
    dep = get_deployment(db, deployment_id)
    connected = _probe_serving_health(settings.model_serving_base_url)
    dep.health_status = "HEALTHY" if connected else "UNHEALTHY"
    dep.last_health_time = _now()
    db.commit()
    db.refresh(dep)
    return {
        "deploymentId": dep.id,
        "name": dep.name,
        "status": dep.status,
        "connected": connected,
        "healthStatus": dep.health_status,
        "lastHealthTime": dep.last_health_time.isoformat() if dep.last_health_time else None,
        "endpointUrl": dep.endpoint_url,
    }