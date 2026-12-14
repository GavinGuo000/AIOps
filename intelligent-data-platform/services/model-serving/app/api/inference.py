"""推理路由（/api/v1/ml/inference）+ 已加载模型列表。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.response import page, success
from ..schemas.inference import PredictRequest
from ..services import inference_service, model_cache

router = APIRouter(prefix="/api/v1/ml", tags=["inference"])


@router.post("/inference/predict")
def predict(payload: PredictRequest, request: Request, db: Session = Depends(get_db)):
    return success(inference_service.predict(db, request, payload, request_type="PREDICT"))


@router.post("/inference/batch")
def batch(payload: PredictRequest, request: Request, db: Session = Depends(get_db)):
    return success(inference_service.predict(db, request, payload, request_type="BATCH"))


@router.get("/models")
def list_loaded_models(page_no: int = Query(1, ge=1, alias="page"),
                       size: int = Query(10, ge=1, le=200)):
    records = model_cache.loaded_models()
    total = len(records)
    sliced = records[(page_no - 1) * size: page_no * size]
    return success(page(sliced, total, page_no, size))


@router.get("/inference/cache")
def cache_stats():
    return success(model_cache.cache_info())