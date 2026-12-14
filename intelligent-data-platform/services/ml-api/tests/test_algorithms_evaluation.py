"""算法中心与评估接口测试（真实指标计算）。"""

from __future__ import annotations


def test_list_algorithms(client):
    resp = client.get("/api/v1/ml/algorithms")
    assert resp.status_code == 200
    data = resp.json()["data"]
    names = {a["name"] for a in data}
    assert len(data) == 20
    assert {"linear_regression", "xgb_classifier", "torch_mlp", "spark_als"} <= names


def test_list_algorithms_framework_filter(client):
    resp = client.get("/api/v1/ml/algorithms", params={"framework": "sklearn"})
    data = resp.json()["data"]
    assert len(data) == 7
    assert all(a["framework"] == "sklearn" for a in data)


def test_get_algorithm_meta(client):
    resp = client.get("/api/v1/ml/algorithms/linear_regression")
    assert resp.status_code == 200
    meta = resp.json()["data"]
    assert meta["name"] == "linear_regression"
    assert meta["taskType"] == "regression"
    assert "parameters" in meta


def test_get_algorithm_not_found(client):
    resp = client.get("/api/v1/ml/algorithms/no_such_algo")
    assert resp.status_code == 404
    assert resp.json()["code"] == 40400


def test_regression_eval(client):
    resp = client.post("/api/v1/ml/evaluation/regression", json={
        "yTrue": [1.0, 2.0, 3.0, 4.0],
        "yPred": [1.0, 2.0, 3.0, 4.0],
    })
    assert resp.status_code == 200
    metrics = resp.json()["data"]
    assert abs(metrics["r2"] - 1.0) < 1e-9
    assert metrics["rmse"] < 1e-9


def test_regression_eval_length_mismatch(client):
    resp = client.post("/api/v1/ml/evaluation/regression", json={
        "yTrue": [1.0, 2.0], "yPred": [1.0],
    })
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_classification_eval(client):
    resp = client.post("/api/v1/ml/evaluation/classification", json={
        "yTrue": [0, 1, 1, 0, 1],
        "yPred": [0, 1, 1, 0, 1],
        "yScore": [0.1, 0.9, 0.8, 0.2, 0.95],
    })
    assert resp.status_code == 200
    metrics = resp.json()["data"]
    assert metrics["accuracy"] == 1.0


def test_clustering_eval(client):
    # 两个明显分离的簇
    x = [[0.0, 0.0], [0.1, 0.0], [0.0, 0.1], [10.0, 10.0], [10.1, 10.0], [10.0, 10.1]]
    resp = client.post("/api/v1/ml/evaluation/clustering", json={
        "x": x, "labels": [0, 0, 0, 1, 1, 1],
    })
    assert resp.status_code == 200
    metrics = resp.json()["data"]
    assert metrics["silhouette"] > 0.9


def test_eval_validation_error(client):
    resp = client.post("/api/v1/ml/evaluation/regression", json={"yTrue": "not-a-list"})
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000