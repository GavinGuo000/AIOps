"""评估业务逻辑：分类/回归/聚类指标 + 模型在数据集上的真实评估。

指标计算全部委托 ml_platform.evaluation（真实计算，禁止假结果）。
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ml_platform.evaluation import classification_metrics, clustering_metrics, regression_metrics
from ml_platform.inference import load_predictor

from ..core.config import settings
from ..core.response import ApiError
from . import dataset_service, model_service

logger = logging.getLogger(__name__)


def eval_regression(payload) -> dict:
    if len(payload.y_true) != len(payload.y_pred):
        raise ApiError(40000, "yTrue 与 yPred 长度不一致")
    if not payload.y_true:
        raise ApiError(40000, "评估样本为空")
    return regression_metrics(payload.y_true, payload.y_pred)


def eval_classification(payload) -> dict:
    if len(payload.y_true) != len(payload.y_pred):
        raise ApiError(40000, "yTrue 与 yPred 长度不一致")
    if payload.y_score is not None and len(payload.y_score) != len(payload.y_true):
        raise ApiError(40000, "yScore 与 yTrue 长度不一致")
    if not payload.y_true:
        raise ApiError(40000, "评估样本为空")
    return classification_metrics(payload.y_true, payload.y_pred,
                                  y_score=payload.y_score, labels=payload.labels)


def eval_clustering(payload) -> dict:
    if len(payload.x) != len(payload.labels):
        raise ApiError(40000, "X 与 labels 长度不一致")
    if not payload.x:
        raise ApiError(40000, "评估样本为空")
    return clustering_metrics(payload.x, payload.labels)


def eval_model(db: Session, payload) -> dict:
    """加载模型对数据集真实预测并计算指标（按任务类型选择指标族）。"""
    if payload.model_id is not None:
        model = model_service.get_model(db, payload.model_id)
    elif payload.model_name:
        model = model_service.find_model_by_name(db, payload.model_name)
    else:
        raise ApiError(40000, "必须提供 modelId 或 modelName")
    version = model_service.resolve_version(db, model, payload.model_version)
    if not version.model_path:
        raise ApiError(40400, f"模型版本无产物路径: {model.name}/{version.version}")
    predictor = load_predictor(version.model_path)

    ds = dataset_service.get_dataset(db, payload.dataset_id)
    limit = min(payload.limit or settings.max_eval_rows, settings.max_eval_rows)
    df = dataset_service.load_df(db, ds, limit=limit)
    target = payload.target_column
    cols = payload.feature_columns or predictor.feature_columns or [c for c in df.columns if c != target]
    cols = [c for c in cols if c != target]
    missing = [c for c in cols if c not in df.columns]
    if missing:
        raise ApiError(40000, f"特征列不存在: {missing}")
    if not cols:
        raise ApiError(40000, "特征列为空")
    preds = predictor.predict_records(df[cols])
    task_type = predictor.task_type

    result: dict = {
        "modelId": model.id,
        "modelName": model.name,
        "modelVersion": version.version,
        "taskType": task_type,
        "rowCount": int(len(df)),
        "predictions": preds,
    }
    if target and target in df.columns:
        y_true = df[target].tolist()
        if task_type == "regression":
            result["metrics"] = regression_metrics(y_true, preds)
        elif task_type == "classification":
            result["metrics"] = classification_metrics(y_true, preds)
    elif task_type == "clustering":
        result["metrics"] = clustering_metrics(df[cols].values.tolist(), preds)
    return result