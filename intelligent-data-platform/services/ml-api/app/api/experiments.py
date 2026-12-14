"""实验追踪路由（/api/v1/ml/experiments）：MLflow Experiment/Run 管理。"""

from __future__ import annotations

from fastapi import APIRouter, Query

from ..core.response import success
from ..schemas.ml import ExperimentCreate
from ..services import experiment_service

router = APIRouter(prefix="/experiments", tags=["experiments"])


@router.get("")
def list_experiments():
    return success(experiment_service.list_experiments())


@router.post("")
def create_experiment(payload: ExperimentCreate):
    return success(experiment_service.create_experiment(payload.name, payload.artifact_location))


# 注意：/runs/... 静态段必须先于 /{experiment_id} 声明，避免路径吞并
@router.get("/runs/{run_id}")
def get_run(run_id: str):
    return success(experiment_service.get_run(run_id))


@router.post("/runs/{run_id}/terminate")
def terminate_run(run_id: str, status: str = Query("KILLED")):
    return success(experiment_service.terminate_run(run_id, status))


@router.get("/{experiment_id}")
def get_experiment(experiment_id: str):
    return success(experiment_service.get_experiment(experiment_id))


@router.delete("/{experiment_id}")
def delete_experiment(experiment_id: str):
    experiment_service.delete_experiment(experiment_id)
    return success(None)


@router.get("/{experiment_id}/runs")
def list_runs(experiment_id: str):
    return success(experiment_service.list_runs(experiment_id))