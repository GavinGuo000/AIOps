"""MLflow 实验/注册封装测试（临时 file store，真实记录，不依赖外部服务）。"""

from __future__ import annotations

import numpy as np
import pytest
from sklearn.linear_model import LinearRegression

from ml_platform.experiments import ExperimentManager
from ml_platform.registry import ModelRegistry


@pytest.fixture
def manager() -> ExperimentManager:
    return ExperimentManager()  # 读取隔离环境中的 file: 临时 tracking uri


def test_experiment_lifecycle(manager):
    exp_id = manager.create_experiment("unit-exp")
    assert exp_id
    # 幂等：同名复用
    assert manager.create_experiment("unit-exp") == exp_id
    info = manager.get_experiment("unit-exp")
    assert info["name"] == "unit-exp"
    assert any(e["experimentId"] == exp_id for e in manager.list_experiments())
    manager.delete_experiment(exp_id)
    assert manager.get_experiment(exp_id)["lifecycleStage"] == "deleted"


def test_run_logging_and_query(manager, tmp_path):
    with manager.start_run(experiment_name="unit-run-exp", run_name="run-1") as run:
        run_id = run.info.run_id
        manager.log_params({"algorithm": "linear_regression", "lr": 0.1})
        manager.log_metrics({"rmse": 1.5})
        manager.log_metric("loss", 0.9, step=1)
        manager.log_metric("loss", 0.5, step=2)
        artifact = tmp_path / "note.txt"
        artifact.write_text("真实 artifact 内容", encoding="utf-8")
        manager.log_artifact(str(artifact))
        manager.log_text("文本记录", "log.txt")

    runs = manager.list_runs(run.info.experiment_id)
    assert len(runs) == 1
    assert runs[0]["runId"] == run_id
    assert runs[0]["params"]["algorithm"] == "linear_regression"
    assert runs[0]["metrics"]["rmse"] == 1.5

    detail = manager.get_run(run_id)
    assert detail["metrics"]["loss"] == 0.5  # 最新 step
    assert "note.txt" in detail["artifacts"]
    manager.terminate_run(run_id, status="FINISHED")
    assert manager.get_run(run_id)["status"] == "FINISHED"


def test_registry_lifecycle(manager, tmp_path):
    registry = ModelRegistry()
    X = np.arange(20, dtype=float).reshape(-1, 1)
    y = (2 * X + 1).ravel()
    model = LinearRegression().fit(X, y)
    with manager.start_run(experiment_name="unit-reg-exp", run_name="reg-run") as run:
        manager.log_model(model, flavor="sklearn", artifact_path="model")
        run_id = run.info.run_id

    reg = registry.register_model(run_id, "unit-model")
    assert reg["name"] == "unit-model"
    assert reg["version"] == "1"

    assert any(m["name"] == "unit-model" for m in registry.list_registered_models())
    versions = registry.list_versions("unit-model")
    assert len(versions) == 1
    assert registry.get_version("unit-model", "1")["runId"] == run_id

    # 阶段切换
    updated = registry.set_stage("unit-model", "1", "Production")
    assert updated["stage"] == "Production"
    assert registry.get_model_uri("unit-model", stage="Production") == "models:/unit-model/Production"
    assert registry.get_model_uri("unit-model") == "models:/unit-model/1"

    # pyfunc 加载并真实预测
    loaded = registry.load_model("unit-model", version="1")
    preds = loaded.predict(X[:3])
    np.testing.assert_allclose(np.asarray(preds).ravel(), (2 * X[:3] + 1).ravel(), atol=1e-6)

    # artifact 下载
    dst = str(tmp_path / "download")
    path = registry.download_artifacts(run_id, "model", dst_path=dst)
    assert path

    registry.delete_version("unit-model", "1")
    assert registry.list_versions("unit-model") == []


def test_registry_invalid_stage():
    with pytest.raises(ValueError):
        ModelRegistry().set_stage("unit-model", "1", "BadStage")