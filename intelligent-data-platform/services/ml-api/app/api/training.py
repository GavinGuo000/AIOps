"""训练任务路由（/api/v1/ml/training/tasks）：对外使用业务 taskId（UUID）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.response import page, success
from ..core.security import audit_name
from ..schemas.ml import TrainingTaskCreate, TrainingTaskUpdate
from ..services import training_service as svc

router = APIRouter(prefix="/training/tasks", tags=["training"])


@router.get("")
def list_tasks(page_no: int = Query(1, ge=1, alias="page"),
               size: int = Query(10, ge=1, le=200), status: str | None = None,
               algorithm: str | None = None, name: str | None = None,
               db: Session = Depends(get_db)):
    records, total = svc.list_tasks(db, page_no, size, status, algorithm, name)
    return success(page(records, total, page_no, size))


@router.post("")
def create_task(payload: TrainingTaskCreate, request: Request, db: Session = Depends(get_db)):
    task = svc.create_task(db, payload, audit_name(request))
    return success(task.to_dict())


@router.get("/{task_id}")
def get_task(task_id: str, db: Session = Depends(get_db)):
    return success(svc.get_task(db, task_id).to_dict())


@router.put("/{task_id}")
def update_task(task_id: str, payload: TrainingTaskUpdate, request: Request,
                db: Session = Depends(get_db)):
    task = svc.update_task(db, task_id, payload, audit_name(request))
    return success(task.to_dict())


@router.delete("/{task_id}")
def delete_task(task_id: str, request: Request, db: Session = Depends(get_db)):
    svc.delete_task(db, task_id, audit_name(request))
    return success(None)


@router.post("/{task_id}/start")
def start_task(task_id: str, request: Request, db: Session = Depends(get_db)):
    task = svc.training_service.start(db, task_id, audit_name(request))
    return success(task.to_dict())


@router.post("/{task_id}/stop")
def stop_task(task_id: str, db: Session = Depends(get_db)):
    task = svc.training_service.stop(db, task_id)
    return success(task.to_dict())


@router.get("/{task_id}/logs")
def task_logs(task_id: str, db: Session = Depends(get_db)):
    return success(svc.task_logs(db, task_id))


@router.get("/{task_id}/metrics")
def task_metrics(task_id: str, db: Session = Depends(get_db)):
    return success(svc.task_metrics(db, task_id))


@router.get("/{task_id}/model")
def task_model(task_id: str, db: Session = Depends(get_db)):
    return success(svc.task_model(db, task_id))