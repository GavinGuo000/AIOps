"""实验追踪业务逻辑：MLflow Experiment/Run 管理透传。

MLflow 不可达时库层抛 ServiceUnavailableError → 全局处理器映射 50300。
"""

from __future__ import annotations

from ml_platform.experiments import ExperimentManager

from ..core.response import ApiError


def _manager() -> ExperimentManager:
    return ExperimentManager()


def create_experiment(name: str, artifact_location: str | None = None) -> dict:
    manager = _manager()
    experiment_id = manager.create_experiment(name, artifact_location=artifact_location)
    exp = manager.get_experiment(experiment_id)
    return exp or {"experimentId": experiment_id, "name": name}


def get_experiment(experiment_id: str) -> dict:
    exp = _manager().get_experiment(experiment_id)
    if exp is None:
        raise ApiError(40400, f"实验不存在: {experiment_id}")
    return exp


def list_experiments() -> list[dict]:
    return _manager().list_experiments()


def delete_experiment(experiment_id: str) -> None:
    get_experiment(experiment_id)
    _manager().delete_experiment(experiment_id)


def list_runs(experiment_id: str) -> list[dict]:
    get_experiment(experiment_id)
    return _manager().list_runs(experiment_id)


def get_run(run_id: str) -> dict:
    return _manager().get_run(run_id)


def terminate_run(run_id: str, status: str = "KILLED") -> dict:
    if status not in ("FINISHED", "FAILED", "KILLED"):
        raise ApiError(40000, f"非法终止状态: {status}（允许 FINISHED/FAILED/KILLED）")
    manager = _manager()
    manager.terminate_run(run_id, status=status)
    return manager.get_run(run_id)