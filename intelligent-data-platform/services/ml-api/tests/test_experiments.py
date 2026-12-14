"""实验追踪接口测试（file 版 MLflow，真实 Experiment/Run 操作）。"""

from __future__ import annotations

import os
import uuid


def test_experiment_lifecycle(client):
    name = f"exp_{uuid.uuid4().hex[:8]}"
    resp = client.post("/api/v1/ml/experiments", json={"name": name})
    assert resp.status_code == 200, resp.text
    exp = resp.json()["data"]
    exp_id = exp["experimentId"]

    resp = client.get("/api/v1/ml/experiments")
    assert any(e["experimentId"] == exp_id for e in resp.json()["data"])

    resp = client.get(f"/api/v1/ml/experiments/{exp_id}")
    assert resp.json()["data"]["name"] == name

    resp = client.get(f"/api/v1/ml/experiments/{exp_id}/runs")
    assert resp.json()["data"] == []

    resp = client.delete(f"/api/v1/ml/experiments/{exp_id}")
    assert resp.json()["code"] == 200


def test_experiment_not_found(client):
    resp = client.get("/api/v1/ml/experiments/999999")
    assert resp.status_code == 404
    assert resp.json()["code"] == 40400


def test_runs_list_get_terminate(client):
    from ml_platform.experiments import ExperimentManager

    name = f"exp_runs_{uuid.uuid4().hex[:8]}"
    manager = ExperimentManager()
    exp_id = manager.create_experiment(name)
    with manager.start_run(experiment_id=exp_id, run_name="unit-run"):
        manager.log_params({"alpha": 0.1})
        manager.log_metric("rmse", 0.5)

    resp = client.get(f"/api/v1/ml/experiments/{exp_id}/runs")
    runs = resp.json()["data"]
    assert len(runs) == 1
    run_id = runs[0]["runId"]

    resp = client.get(f"/api/v1/ml/experiments/runs/{run_id}")
    detail = resp.json()["data"]
    assert detail["params"]["alpha"] == "0.1"
    assert detail["metrics"]["rmse"] == 0.5

    resp = client.post(f"/api/v1/ml/experiments/runs/{run_id}/terminate", params={"status": "KILLED"})
    assert resp.status_code == 200
    assert resp.json()["data"]["status"] == "KILLED"