"""推理业务逻辑：真实预测 + Doris 结果回写（失败降级）+ 推理日志落库。

- 预测委托 ml_platform.inference.Predictor（bundle 内含特征 Pipeline）；
- writeToDoris=true 时，记录需含 product_id/forecast_date，写入 ads.ads_sales_forecast；
  Doris 不可达 → dorisWritten=false + dorisError，不阻断预测返回；
- 每次请求写 ml_inference_log（成功/失败均记录；日志写库失败仅告警）。
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone

from fastapi import Request
from sqlalchemy.orm import Session

from ml_platform import doris

from ..core.config import settings
from ..core.response import ApiError, trace_id_var
from ..core.security import current_user
from ..models.ml import MlInferenceLog
from . import model_cache

logger = logging.getLogger(__name__)


def _write_log(db: Session, request: Request, model, version, features: list,
               preds: list | None, latency_ms: int, status: str,
               error: str | None = None, doris_written: bool = False,
               request_type: str = "PREDICT") -> None:
    """写推理日志（失败仅告警，不影响预测主流程）。"""
    try:
        user = current_user(request)
        log = MlInferenceLog(
            trace_id=trace_id_var.get() or None,
            model_id=model.id if model is not None else None,
            model_name=model.name if model is not None else None,
            model_version=version.version if version is not None else None,
            user_id=str(user.get("id") or request.headers.get("X-User-Id") or ""),
            client_ip=request.client.host if request.client else None,
            request_type=request_type,
            batch_size=len(features),
            input_json={"features": features},
            output_json={"predictions": preds} if preds is not None else None,
            latency_ms=latency_ms,
            status=status,
            error_message=error,
            doris_written=1 if doris_written else 0,
        )
        db.add(log)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("推理日志写库失败（忽略）: %s", exc)


def predict(db: Session, request: Request, payload, request_type: str = "PREDICT") -> dict:
    """执行预测（单条 PREDICT / 批量 BATCH 共用链路）。"""
    features = payload.features
    if len(features) > settings.max_batch_size:
        raise ApiError(40000, f"样本数超限: {len(features)} > {settings.max_batch_size}")
    start = time.perf_counter()
    model = version = None
    try:
        predictor, model, version = model_cache.get_predictor(
            db, payload.model_id, payload.model_name, payload.model_version
        )
        preds = predictor.predict_records(features)
    except Exception as exc:
        latency_ms = int((time.perf_counter() - start) * 1000)
        _write_log(db, request, model, version, features, None, latency_ms,
                   status="FAILED", error=str(exc), request_type=request_type)
        raise
    latency_ms = int((time.perf_counter() - start) * 1000)

    # Doris 回写（可选；失败降级不阻断）
    doris_written = False
    doris_error: str | None = None
    if payload.write_to_doris:
        predict_time = datetime.now(timezone.utc).isoformat()
        rows = []
        for record, pred in zip(features, preds):
            if isinstance(record, dict) and record.get("product_id") is not None \
                    and record.get("forecast_date") is not None:
                rows.append({
                    "product_id": record["product_id"],
                    "forecast_date": record["forecast_date"],
                    "forecast_amount": pred,
                    "model_name": model.name,
                    "model_version": version.version,
                    "predict_time": predict_time,
                })
        if rows:
            try:
                doris.stream_load(rows, "ads_sales_forecast", database="ads")
                doris_written = True
            except Exception as exc:
                doris_error = str(exc)
                logger.warning("Doris 写入失败（降级，不阻断预测）: %s", exc)
        else:
            doris_error = "记录缺少 product_id/forecast_date，无法写入 Doris"

    result = {
        "modelId": model.id,
        "modelName": model.name,
        "modelVersion": version.version,
        "taskType": predictor.task_type,
        "predictions": preds,
        "count": len(preds),
        "latencyMs": latency_ms,
        "dorisWritten": doris_written,
    }
    if doris_error:
        result["dorisError"] = doris_error
    _write_log(db, request, model, version, features, preds, latency_ms,
               status="SUCCESS", doris_written=doris_written, request_type=request_type)
    return result