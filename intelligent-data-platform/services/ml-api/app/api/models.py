"""模型路由（/api/v1/ml/models）：平台模型/版本管理 + MLflow Registry 透传。

注意：/registry/... 与 /versions/... 静态段先于 /{model_id} 声明。
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.response import page, success
from ..core.security import audit_name
from ..schemas.ml import ModelCreate, ModelUpdate, ModelVersionCreate, StageUpdate
from ..services import model_service

router = APIRouter(prefix="/models", tags=["models"])


# ---------- MLflow Model Registry 透传 ----------

@router.get("/registry/list")
def registry_list():
    return success(model_service.registry_list())


@router.get("/registry/{name}/versions")
def registry_versions(name: str):
    return success(model_service.registry_versions(name))


@router.put("/registry/{name}/versions/{version}/stage")
def registry_set_stage(name: str, version: str, payload: StageUpdate):
    return success(model_service.registry_set_stage(name, version, payload.stage))


# ---------- 平台模型 CRUD ----------

@router.get("")
def list_models(page_no: int = Query(1, ge=1, alias="page"),
                size: int = Query(10, ge=1, le=200), name: str | None = None,
                framework: str | None = None,
                task_type: str | None = Query(None, alias="taskType"),
                db: Session = Depends(get_db)):
    records, total = model_service.list_models(db, page_no, size, name, framework, task_type)
    return success(page(records, total, page_no, size))


@router.post("")
def create_model(payload: ModelCreate, request: Request, db: Session = Depends(get_db)):
    model = model_service.create_model(db, payload, audit_name(request))
    return success(model.to_dict())


@router.get("/{model_id}")
def get_model(model_id: int, db: Session = Depends(get_db)):
    return success(model_service.get_model(db, model_id).to_dict())


@router.put("/{model_id}")
def update_model(model_id: int, payload: ModelUpdate, request: Request,
                 db: Session = Depends(get_db)):
    model = model_service.update_model(db, model_id, payload, audit_name(request))
    return success(model.to_dict())


@router.delete("/{model_id}")
def delete_model(model_id: int, request: Request, db: Session = Depends(get_db)):
    model_service.delete_model(db, model_id, audit_name(request))
    return success(None)


# ---------- 模型版本 ----------

@router.get("/{model_id}/versions")
def list_versions(model_id: int, db: Session = Depends(get_db)):
    return success(model_service.list_versions(db, model_id))


@router.post("/{model_id}/versions")
def create_version(model_id: int, payload: ModelVersionCreate, request: Request,
                   db: Session = Depends(get_db)):
    mv = model_service.create_version(db, model_id, payload, audit_name(request))
    return success(mv.to_dict())


@router.get("/versions/{version_id}")
def get_version(version_id: int, db: Session = Depends(get_db)):
    return success(model_service.get_version(db, version_id).to_dict())


@router.put("/versions/{version_id}/stage")
def set_stage(version_id: int, payload: StageUpdate, request: Request,
              db: Session = Depends(get_db)):
    mv = model_service.set_stage(db, version_id, payload.stage, audit_name(request))
    return success(mv.to_dict())