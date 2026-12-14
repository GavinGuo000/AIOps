"""数据集路由（/api/v1/ml/datasets）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.response import page, success
from ..core.security import audit_name
from ..schemas.ml import DatasetCreate, DatasetUpdate, SplitRequest
from ..services import dataset_service

router = APIRouter(prefix="/datasets", tags=["datasets"])


@router.get("")
def list_datasets(request: Request, page_no: int = Query(1, ge=1, alias="page"),
                  size: int = Query(10, ge=1, le=200), name: str | None = None,
                  source_type: str | None = Query(None, alias="sourceType"),
                  db: Session = Depends(get_db)):
    records, total = dataset_service.list_datasets(db, page_no, size, name, source_type)
    return success(page(records, total, page_no, size))


@router.post("")
def create_dataset(payload: DatasetCreate, request: Request, db: Session = Depends(get_db)):
    ds = dataset_service.create_dataset(db, payload, audit_name(request))
    return success(ds.to_dict())


@router.post("/upload")
def upload_dataset(request: Request, file: UploadFile = File(...), name: str = Form(...),
                   description: str | None = Form(None), db: Session = Depends(get_db)):
    ds = dataset_service.upload_dataset(db, file, name, description, audit_name(request))
    return success(ds.to_dict())


@router.get("/{dataset_id}")
def get_dataset(dataset_id: int, db: Session = Depends(get_db)):
    return success(dataset_service.get_dataset(db, dataset_id).to_dict())


@router.put("/{dataset_id}")
def update_dataset(dataset_id: int, payload: DatasetUpdate, request: Request,
                   db: Session = Depends(get_db)):
    ds = dataset_service.update_dataset(db, dataset_id, payload, audit_name(request))
    return success(ds.to_dict())


@router.delete("/{dataset_id}")
def delete_dataset(dataset_id: int, request: Request, db: Session = Depends(get_db)):
    dataset_service.delete_dataset(db, dataset_id, audit_name(request))
    return success(None)


@router.post("/{dataset_id}/upload")
def upload_to_dataset(dataset_id: int, request: Request, file: UploadFile = File(...),
                      db: Session = Depends(get_db)):
    ds = dataset_service.upload_to_dataset(db, dataset_id, file, audit_name(request))
    return success(ds.to_dict())


@router.post("/{dataset_id}/refresh")
def refresh_dataset(dataset_id: int, request: Request, db: Session = Depends(get_db)):
    ds = dataset_service.refresh_dataset(db, dataset_id, audit_name(request))
    return success(ds.to_dict())


@router.get("/{dataset_id}/versions")
def list_versions(dataset_id: int, db: Session = Depends(get_db)):
    return success(dataset_service.list_versions(db, dataset_id))


@router.get("/{dataset_id}/preview")
def preview_dataset(dataset_id: int, limit: int = Query(20, ge=1, le=1000),
                    offset: int = Query(0, ge=0), version: str | None = None,
                    db: Session = Depends(get_db)):
    return success(dataset_service.preview_dataset(db, dataset_id, limit, offset, version))


@router.get("/{dataset_id}/stats")
def stats_dataset(dataset_id: int, db: Session = Depends(get_db)):
    return success(dataset_service.stats_dataset(db, dataset_id))


@router.post("/{dataset_id}/split")
def split_dataset(dataset_id: int, payload: SplitRequest, db: Session = Depends(get_db)):
    return success(dataset_service.split_dataset_api(db, dataset_id, payload))