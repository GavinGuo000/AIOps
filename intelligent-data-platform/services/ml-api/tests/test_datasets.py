"""数据集接口测试：创建/上传/预览/统计/划分/版本/刷新/删除。"""

from __future__ import annotations

import os

import pytest

try:
    import pyspark  # noqa: F401
    HAS_PYSPARK = True
except ImportError:
    HAS_PYSPARK = False


def test_create_csv_ready(client, csv_path):
    resp = client.post("/api/v1/ml/datasets", json={
        "name": "ds_ready", "sourceType": "CSV", "sourceConfig": {"path": csv_path},
    })
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["status"] == "READY"
    assert data["rowCount"] == 80
    assert data["columnCount"] == 3
    assert data["currentVersion"] == "v1"
    assert len(data["schemaJson"]) == 3


def test_create_bad_path_init(client):
    resp = client.post("/api/v1/ml/datasets", json={
        "name": "ds_bad", "sourceType": "CSV", "sourceConfig": {"path": "/no/such/file.csv"},
    })
    assert resp.status_code == 200
    assert resp.json()["data"]["status"] == "INIT"


def test_duplicate_name(client, dataset_id):
    name = client.get(f"/api/v1/ml/datasets/{dataset_id}").json()["data"]["name"]
    resp = client.post("/api/v1/ml/datasets", json={
        "name": name, "sourceType": "CSV", "sourceConfig": {"path": "/tmp/x.csv"},
    })
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_upload_multipart(client, csv_path):
    with open(csv_path, "rb") as fh:
        resp = client.post(
            "/api/v1/ml/datasets/upload",
            files={"file": ("train.csv", fh, "text/csv")},
            data={"name": "ds_upload", "description": "上传测试"},
        )
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["status"] == "READY"
    assert data["fileFormat"] == "csv"
    assert os.path.isfile(data["storagePath"])


def test_preview_stats_split(client, dataset_id):
    resp = client.get(f"/api/v1/ml/datasets/{dataset_id}/preview", params={"limit": 5, "offset": 2})
    data = resp.json()["data"]
    assert data["total"] == 80
    assert len(data["rows"]) == 5
    assert data["offset"] == 2

    resp = client.get(f"/api/v1/ml/datasets/{dataset_id}/stats")
    stats = resp.json()["data"]
    assert stats["rowCount"] == 80
    assert len(stats["columns"]) == 3

    resp = client.post(f"/api/v1/ml/datasets/{dataset_id}/split", json={
        "train": 0.7, "val": 0.15, "test": 0.15, "seed": 42,
    })
    splits = resp.json()["data"]
    assert splits["train"]["rowCount"] == 56
    assert splits["val"]["rowCount"] == 12
    assert splits["test"]["rowCount"] == 12


def test_versions_and_refresh(client, dataset_id):
    resp = client.get(f"/api/v1/ml/datasets/{dataset_id}/versions")
    assert len(resp.json()["data"]) == 1

    resp = client.post(f"/api/v1/ml/datasets/{dataset_id}/refresh")
    assert resp.status_code == 200
    assert resp.json()["data"]["currentVersion"] == "v2"

    resp = client.get(f"/api/v1/ml/datasets/{dataset_id}/versions")
    versions = resp.json()["data"]
    assert [v["version"] for v in versions] == ["v1", "v2"]


def test_upload_new_version(client, dataset_id, csv_path):
    with open(csv_path, "rb") as fh:
        resp = client.post(
            f"/api/v1/ml/datasets/{dataset_id}/upload",
            files={"file": ("more.csv", fh, "text/csv")},
        )
    assert resp.status_code == 200
    assert resp.json()["data"]["currentVersion"] == "v2"


def test_update_delete(client, dataset_id):
    resp = client.put(f"/api/v1/ml/datasets/{dataset_id}", json={"description": "更新描述"})
    assert resp.json()["data"]["description"] == "更新描述"

    resp = client.delete(f"/api/v1/ml/datasets/{dataset_id}")
    assert resp.json()["code"] == 200
    resp = client.get(f"/api/v1/ml/datasets/{dataset_id}")
    assert resp.status_code == 404
    assert resp.json()["code"] == 40400


def test_list_pagination(client, dataset_id):
    resp = client.get("/api/v1/ml/datasets", params={"page": 1, "size": 10})
    data = resp.json()["data"]
    assert data["total"] >= 1
    assert data["page"] == 1
    assert isinstance(data["records"], list)


@pytest.mark.skipif(HAS_PYSPARK, reason="pyspark 已安装时 Doris 加载走真实 Spark 会话，单测跳过")
def test_doris_unavailable(client):
    resp = client.post("/api/v1/ml/datasets", json={
        "name": "ds_doris", "sourceType": "DORIS",
        "sourceConfig": {"database": "ads", "table": "ads_order_daily"},
    })
    ds_id = resp.json()["data"]["id"]
    resp = client.get(f"/api/v1/ml/datasets/{ds_id}/preview")
    assert resp.status_code == 503
    assert resp.json()["code"] == 50300