"""训练任务接口测试：真实训练 linear_regression + 状态机 + 停止 + 模型注册。"""

from __future__ import annotations

import os
import time

import pytest


def _wait_status(client, task_id, targets, timeout=120):
    """轮询任务状态直到进入目标集合。"""
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        body = client.get(f"/api/v1/ml/training/tasks/{task_id}").json()
        last = body["data"]
        if last["status"] in targets:
            return last
        time.sleep(0.5)
    raise AssertionError(f"等待状态 {targets} 超时，当前: {last}")


def _create_task(client, dataset_id, **extra):
    payload = {
        "taskName": "linear-regression-test",
        "algorithm": "linear_regression",
        "datasetId": dataset_id,
        "targetColumn": "y",
        "uploadMinio": False,
        "registerModelName": "test_lr_model",
    }
    payload.update(extra)
    resp = client.post("/api/v1/ml/training/tasks", json=payload)
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]


def test_training_full_lifecycle(client, dataset_id):
    task = _create_task(client, dataset_id)
    assert task["status"] == "PENDING"
    task_id = task["taskId"]

    resp = client.post(f"/api/v1/ml/training/tasks/{task_id}/start")
    assert resp.status_code == 200
    assert resp.json()["data"]["status"] == "RUNNING"

    final = _wait_status(client, task_id, {"SUCCESS", "FAILED", "STOPPED"})
    assert final["status"] == "SUCCESS", final.get("errorMessage")
    assert final["metrics"]["val"]["r2"] > 0.9
    assert final["metrics"]["test"]["r2"] > 0.9
    assert final["modelPath"] and os.path.isdir(final["modelPath"])
    assert final["modelId"]

    # 日志/指标/模型端点
    logs = client.get(f"/api/v1/ml/training/tasks/{task_id}/logs").json()["data"]
    assert logs["attempt"] == 1
    assert "训练任务成功结束" in logs["logs"]

    metrics = client.get(f"/api/v1/ml/training/tasks/{task_id}/metrics").json()["data"]
    assert metrics["metrics"]["val"]["r2"] > 0.9
    assert metrics["durationMs"] >= 0

    model = client.get(f"/api/v1/ml/training/tasks/{task_id}/model").json()["data"]
    assert model["model"]["name"] == "test_lr_model"
    assert model["versions"][0]["version"] == "v1"
    assert model["versions"][0]["modelPath"] == final["modelPath"]


def test_stop_invalid_state(client, dataset_id):
    task = _create_task(client, dataset_id, taskName="stop-invalid")
    resp = client.post(f"/api/v1/ml/training/tasks/{task['taskId']}/stop")
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_create_unknown_algorithm(client, dataset_id):
    resp = client.post("/api/v1/ml/training/tasks", json={
        "taskName": "bad-algo", "algorithm": "no_such_algo", "datasetId": dataset_id,
    })
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_create_missing_dataset(client):
    resp = client.post("/api/v1/ml/training/tasks", json={
        "taskName": "bad-ds", "algorithm": "linear_regression", "datasetId": 99999,
    })
    assert resp.status_code == 404
    assert resp.json()["code"] == 40400


def test_failed_then_restart(client, dataset_id):
    # 目标列不存在 → 训练 FAILED；FAILED 可再次启动（attempt 递增）
    task = _create_task(client, dataset_id, taskName="fail-restart", targetColumn="no_such_col")
    task_id = task["taskId"]
    client.post(f"/api/v1/ml/training/tasks/{task_id}/start")
    final = _wait_status(client, task_id, {"FAILED"})
    assert "no_such_col" in final["errorMessage"]

    resp = client.post(f"/api/v1/ml/training/tasks/{task_id}/start")
    assert resp.status_code == 200
    _wait_status(client, task_id, {"FAILED"})
    logs = client.get(f"/api/v1/ml/training/tasks/{task_id}/logs").json()["data"]
    assert logs["attempt"] == 2


def test_update_running_forbidden(client, dataset_id):
    task = _create_task(client, dataset_id, taskName="update-running")
    task_id = task["taskId"]
    client.post(f"/api/v1/ml/training/tasks/{task_id}/start")
    try:
        resp = client.put(f"/api/v1/ml/training/tasks/{task_id}", json={"taskName": "new"})
        # RUNNING 中禁止修改；若训练极快已结束则允许（两种均合法）
        if resp.status_code == 400:
            assert resp.json()["code"] == 40000
        else:
            assert resp.status_code == 200
    finally:
        _wait_status(client, task_id, {"SUCCESS", "FAILED", "STOPPED"})


def test_torch_stop(client, dataset_id):
    pytest.importorskip("torch")
    task = _create_task(
        client, dataset_id,
        taskName="torch-stop", algorithm="torch_mlp",
        parameters={"epochs": 3000, "batch_size": 8},
    )
    task_id = task["taskId"]
    client.post(f"/api/v1/ml/training/tasks/{task_id}/start")
    _wait_status(client, task_id, {"RUNNING"}, timeout=30)
    resp = client.post(f"/api/v1/ml/training/tasks/{task_id}/stop")
    assert resp.status_code == 200
    final = _wait_status(client, task_id, {"STOPPED", "FAILED", "SUCCESS"}, timeout=120)
    assert final["status"] == "STOPPED"