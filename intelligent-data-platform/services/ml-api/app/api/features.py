"""特征工程路由（/api/v1/ml/features）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.response import page, success
from ..core.security import audit_name
from ..schemas.ml import FeatureCreate, FeatureUpdate
from ..services import feature_service

router = APIRouter(prefix="/features", tags=["features"])


@router.get("")
def list_features(page_no: int = Query(1, ge=1, alias="page"),
                  size: int = Query(10, ge=1, le=200), name: str | None = None,
                  dataset_id: int | None = Query(None, alias="datasetId"),
                  db: Session = Depends(get_db)):
    records, total = feature_service.list_features(db, page_no, size, name, dataset_id)
    return success(page(records, total, page_no, size))


@router.post("")
def create_feature(payload: FeatureCreate, request: Request, db: Session = Depends(get_db)):
    feat = feature_service.create_feature(db, payload, audit_name(request))
    return success(feat.to_dict())


@router.get("/{feature_id}")
def get_feature(feature_id: int, db: Session = Depends(get_db)):
    return success(feature_service.get_feature(db, feature_id).to_dict())


@router.put("/{feature_id}")
def update_feature(feature_id: int, payload: FeatureUpdate, request: Request,
                   db: Session = Depends(get_db)):
    feat = feature_service.update_feature(db, feature_id, payload, audit_name(request))
    return success(feat.to_dict())


@router.delete("/{feature_id}")
def delete_feature(feature_id: int, request: Request, db: Session = Depends(get_db)):
    feature_service.delete_feature(db, feature_id, audit_name(request))
    return success(None)


@router.post("/{feature_id}/fit")
def fit_feature(feature_id: int, request: Request, db: Session = Depends(get_db)):
    feat = feature_service.fit_feature(db, feature_id, audit_name(request))
    return success(feat.to_dict())


@router.get("/{feature_id}/stats")
def stats_feature(feature_id: int, db: Session = Depends(get_db)):
    return success(feature_service.stats_feature(db, feature_id))


@router.get("/{feature_id}/versions")
def list_versions(feature_id: int, db: Session = Depends(get_db)):
    feature_service.get_feature(db, feature_id)
    return success(feature_service.list_versions(feature_id))