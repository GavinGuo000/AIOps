"""模型/版本/阶段与部署接口测试（部署健康探测用 monkeypatch 隔离）。"""

from __future__ import annotations

import os


def _create_model(client, name="model_test"):
    resp = client.post("/api/v1/ml/models", json={
        "name": name, "algorithm": "linear_regression",
        "framework": "sklearn", "taskType": "regression",
        "tags": {"case": "unit-test"},
    })
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]


def _create_version(client, model_id, **extra):
    payload = {"modelPath": "/tmp/model-bundle", "description": "手工登记"}
    payload.update(extra)
    resp = client.post(f"/api/v1/ml/models/{model_id}/versions", json=payload)
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]


def test_model_crud(client):
    model = _create_model(client)
    assert model["status"] == "ACTIVE"

    resp = client.get("/api/v1/ml/models", params={"page": 1, "size": 10})
    assert resp.json()["data"]["total"] == 1

    resp = client.put(f"/api/v1/ml/models/{model['id']}", json={"description": "更新"})
    assert resp.json()["data"]["description"] == "更新"

    resp = client.delete(f"/api/v1/ml/models/{model['id']}")
    assert resp.json()["code"] == 200
    assert client.get(f"/api/v1/ml/models/{model['id']}").status_code == 404


def test_model_duplicate_name(client):
    _create_model(client, name="dup_model")
    resp = client.post("/api/v1/ml/models", json={"name": "dup_model"})
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_versions_and_stage(client):
    model = _create_model(client, name="model_versions")
    v1 = _create_version(client, model["id"])
    assert v1["version"] == "v1"
    assert v1["stage"] == "NONE"

    v2 = _create_version(client, model["id"], version="v2")
    assert v2["version"] == "v2"

    resp = client.get(f"/api/v1/ml/models/{model['id']}/versions")
    assert len(resp.json()["data"]) == 2
    assert client.get(f"/api/v1/ml/models/{model['id']}").json()["data"]["latestVersion"] == "v2"

    resp = client.put(f"/api/v1/ml/models/versions/{v2['id']}/stage", json={"stage": "PRODUCTION"})
    assert resp.status_code == 200
    assert resp.json()["data"]["stage"] == "PRODUCTION"

    resp = client.put(f"/api/v1/ml/models/versions/{v2['id']}/stage", json={"stage": "BAD"})
    assert resp.status_code == 400


def test_registry_list(client):
    # file 版 MLflow 可用：注册模型列表为空但接口成功
    resp = client.get("/api/v1/ml/models/registry/list")
    assert resp.status_code == 200
    assert isinstance(resp.json()["data"], list)


def _create_deployment(client, model_id, version_id, name="dep_test"):
    resp = client.post("/api/v1/ml/deployments", json={
        "name": name, "modelId": model_id, "modelVersionId": version_id,
    })
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]


def test_deployment_start_health_stop(client, monkeypatch):
    monkeypatch.setattr("app.services.deployment_service._probe_serving_health", lambda base_url: True)
    model = _create_model(client, name="model_dep")
    version = _create_version(client, model["id"])
    dep = _create_deployment(client, model["id"], version["id"])
    assert dep["status"] == "PENDING"

    resp = client.post(f"/api/v1/ml/deployments/{dep['id']}/start")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["status"] == "RUNNING"
    assert data["healthStatus"] == "HEALTHY"
    assert data["endpointUrl"].endswith("/api/v1/ml/inference/predict")

    resp = client.get(f"/api/v1/ml/deployments/{dep['id']}/health")
    assert resp.json()["data"]["connected"] is True

    # 运行中禁止删除
    assert client.delete(f"/api/v1/ml/deployments/{dep['id']}").status_code == 400

    resp = client.post(f"/api/v1/ml/deployments/{dep['id']}/stop")
    assert resp.json()["data"]["status"] == "STOPPED"


def test_deployment_start_unreachable(client, monkeypatch):
    monkeypatch.setattr("app.services.deployment_service._probe_serving_health", lambda base_url: False)
    model = _create_model(client, name="model_dep_fail")
    version = _create_version(client, model["id"])
    dep = _create_deployment(client, model["id"], version["id"], name="dep_fail")

    resp = client.post(f"/api/v1/ml/deployments/{dep['id']}/start")
    assert resp.status_code == 503
    assert resp.json()["code"] == 50300
    assert client.get(f"/api/v1/ml/deployments/{dep['id']}").json()["data"]["status"] == "FAILED"


def test_deployment_version_mismatch(client):
    m1 = _create_model(client, name="m1")
    m2 = _create_model(client, name="m2")
    v2 = _create_version(client, m2["id"])
    resp = client.post("/api/v1/ml/deployments", json={
        "name": "dep_mismatch", "modelId": m1["id"], "modelVersionId": v2["id"],
    })
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000