"""特征工程接口测试：创建/拟合/版本/统计。"""

from __future__ import annotations

import os


def _create_feature(client, dataset_id, name="feat_test"):
    resp = client.post("/api/v1/ml/features", json={
        "name": name,
        "datasetId": dataset_id,
        "targetColumn": "y",
        "pipelineConfig": {"steps": [
            {"type": "imputer", "strategy": "median"},
            {"type": "scaler"},
        ]},
    })
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]


def test_create_draft(client, dataset_id):
    data = _create_feature(client, dataset_id)
    assert data["status"] == "DRAFT"
    assert data["version"] == 0


def test_fit_and_versions(client, dataset_id):
    feat = _create_feature(client, dataset_id)
    resp = client.post(f"/api/v1/ml/features/{feat['id']}/fit")
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["status"] == "FITTED"
    assert data["version"] == 1
    assert os.path.isfile(data["artifactPath"])
    assert data["statsJson"]["columns"]

    # 再次拟合 → v2，历史产物保留
    resp = client.post(f"/api/v1/ml/features/{feat['id']}/fit")
    data = resp.json()["data"]
    assert data["version"] == 2

    resp = client.get(f"/api/v1/ml/features/{feat['id']}/versions")
    versions = resp.json()["data"]
    assert len(versions) == 2


def test_stats(client, dataset_id):
    feat = _create_feature(client, dataset_id, name="feat_stats")
    resp = client.get(f"/api/v1/ml/features/{feat['id']}/stats")
    assert resp.status_code == 200
    assert resp.json()["data"]["columns"]


def test_fit_without_dataset(client):
    resp = client.post("/api/v1/ml/features", json={
        "name": "feat_no_ds", "pipelineConfig": {"steps": [{"type": "scaler"}]},
    })
    feat_id = resp.json()["data"]["id"]
    resp = client.post(f"/api/v1/ml/features/{feat_id}/fit")
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_fit_invalid_steps(client, dataset_id):
    resp = client.post("/api/v1/ml/features", json={
        "name": "feat_bad_steps", "datasetId": dataset_id,
        "pipelineConfig": {"steps": [{"type": "no_such_step"}]},
    })
    feat_id = resp.json()["data"]["id"]
    resp = client.post(f"/api/v1/ml/features/{feat_id}/fit")
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000
    assert client.get(f"/api/v1/ml/features/{feat_id}").json()["data"]["status"] == "ERROR"


def test_update_delete(client, dataset_id):
    feat = _create_feature(client, dataset_id, name="feat_crud")
    resp = client.put(f"/api/v1/ml/features/{feat['id']}", json={"description": "描述"})
    assert resp.json()["data"]["description"] == "描述"
    resp = client.delete(f"/api/v1/ml/features/{feat['id']}")
    assert resp.json()["code"] == 200
    assert client.get(f"/api/v1/ml/features/{feat['id']}").status_code == 404