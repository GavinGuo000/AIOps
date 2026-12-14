"""模型部署路由（/api/v1/ml/deployments）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.response import page, success
from ..core.security import audit_name
from ..schemas.ml import DeploymentCreate, DeploymentUpdate
from ..services import deployment_service

router = APIRouter(prefix="/deployments", tags=["deployments"])


@router.get("")
def list_deployments(page_no: int = Query(1, ge=1, alias="page"),
                     size: int = Query(10, ge=1, le=200), status: str | None = None,
                     model_id: int | None = Query(None, alias="modelId"),
                     db: Session = Depends(get_db)):
    records, total = deployment_service.list_deployments(db, page_no, size, status, model_id)
    return success(page(records, total, page_no, size))


@router.post("")
def create_deployment(payload: DeploymentCreate, request: Request, db: Session = Depends(get_db)):
    dep = deployment_service.create_deployment(db, payload, audit_name(request))
    return success(dep.to_dict())


@router.get("/{deployment_id}")
def get_deployment(deployment_id: int, db: Session = Depends(get_db)):
    return success(deployment_service.get_deployment(db, deployment_id).to_dict())


@router.put("/{deployment_id}")
def update_deployment(deployment_id: int, payload: DeploymentUpdate, request: Request,
                      db: Session = Depends(get_db)):
    dep = deployment_service.update_deployment(db, deployment_id, payload, audit_name(request))
    return success(dep.to_dict())


@router.delete("/{deployment_id}")
def delete_deployment(deployment_id: int, request: Request, db: Session = Depends(get_db)):
    deployment_service.delete_deployment(db, deployment_id, audit_name(request))
    return success(None)


@router.post("/{deployment_id}/start")
def start_deployment(deployment_id: int, request: Request, db: Session = Depends(get_db)):
    dep = deployment_service.start_deployment(db, deployment_id, audit_name(request))
    return success(dep.to_dict())


@router.post("/{deployment_id}/stop")
def stop_deployment(deployment_id: int, request: Request, db: Session = Depends(get_db)):
    dep = deployment_service.stop_deployment(db, deployment_id, audit_name(request))
    return success(dep.to_dict())


@router.get("/{deployment_id}/health")
def health_deployment(deployment_id: int, db: Session = Depends(get_db)):
    return success(deployment_service.health_deployment(db, deployment_id))