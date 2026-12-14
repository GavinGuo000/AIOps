"""评估路由（/api/v1/ml/evaluation）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.response import success
from ..schemas.ml import (
    ClassificationEvalRequest,
    ClusteringEvalRequest,
    ModelEvalRequest,
    RegressionEvalRequest,
)
from ..services import evaluation_service

router = APIRouter(prefix="/evaluation", tags=["evaluation"])


@router.post("/classification")
def eval_classification(payload: ClassificationEvalRequest):
    return success(evaluation_service.eval_classification(payload))


@router.post("/regression")
def eval_regression(payload: RegressionEvalRequest):
    return success(evaluation_service.eval_regression(payload))


@router.post("/clustering")
def eval_clustering(payload: ClusteringEvalRequest):
    return success(evaluation_service.eval_clustering(payload))


@router.post("/model")
def eval_model(payload: ModelEvalRequest, request: Request, db: Session = Depends(get_db)):
    return success(evaluation_service.eval_model(db, payload))