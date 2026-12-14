"""推理接口测试：真实模型预测/批量/日志/Doris 降级/错误码/认证。"""

from __future__ import annotations


def test_predict_by_id(client, model_row):
    model_id, _ = model_row
    resp = client.post("/api/v1/ml/inference/predict", json={
        "modelId": model_id,
        "features": [{"x1": 1.0, "x2": 1.0}, {"x1": 2.0, "x2": 0.0}],
    })
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["modelId"] == model_id
    assert data["modelName"] == "serving_lr"
    assert data["modelVersion"] == "v1"
    assert data["count"] == 2
    assert data["taskType"] == "regression"
    assert data["dorisWritten"] is False
    assert data["latencyMs"] >= 0
    # y = 3*x1 + 2*x2 + 1 → 6 与 7（允许训练噪声误差）
    assert abs(data["predictions"][0] - 6.0) < 0.5
    assert abs(data["predictions"][1] - 7.0) < 0.5


def test_predict_by_name_version(client, model_row):
    resp = client.post("/api/v1/ml/inference/predict", json={
        "modelName": "serving_lr", "modelVersion": "v1",
        "features": [{"x1": 0.0, "x2": 0.0}],
    })
    assert resp.status_code == 200
    assert abs(resp.json()["data"]["predictions"][0] - 1.0) < 0.5


def test_predict_production_priority(client, model_row):
    from app.core.database import get_session_factory
    from app.models.ml import MlModelVersion

    model_id, version_id = model_row
    db = get_session_factory()()
    try:
        # 追加 v2（无产物路径）并置 v1 为 PRODUCTION：缺省版本应解析到 v1
        mv2 = MlModelVersion(model_id=model_id, version="v2", stage="NONE")
        db.add(mv2)
        mv1 = db.get(MlModelVersion, version_id)
        mv1.stage = "PRODUCTION"
        db.commit()
    finally:
        db.close()
    resp = client.post("/api/v1/ml/inference/predict", json={
        "modelId": model_id, "features": [{"x1": 1.0, "x2": 1.0}],
    })
    assert resp.status_code == 200
    assert resp.json()["data"]["modelVersion"] == "v1"


def test_batch_and_log(client, model_row):
    from app.core.database import get_session_factory
    from app.models.ml import MlInferenceLog

    model_id, _ = model_row
    features = [{"x1": float(i), "x2": 0.0} for i in range(5)]
    resp = client.post("/api/v1/ml/inference/batch", json={
        "modelId": model_id, "features": features,
    })
    assert resp.status_code == 200
    assert resp.json()["data"]["count"] == 5

    db = get_session_factory()()
    try:
        logs = db.query(MlInferenceLog).all()
        assert len(logs) == 1
        log = logs[0]
        assert log.request_type == "BATCH"
        assert log.batch_size == 5
        assert log.status == "SUCCESS"
        assert log.model_id == model_id
        assert log.trace_id
        assert log.output_json["predictions"]
        assert log.latency_ms >= 0
    finally:
        db.close()


def test_models_list(client, model_row):
    model_id, _ = model_row
    client.post("/api/v1/ml/inference/predict", json={
        "modelId": model_id, "features": [{"x1": 1.0, "x2": 1.0}],
    })
    resp = client.get("/api/v1/ml/models")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["total"] >= 1
    assert any(m["modelName"] == "serving_lr" for m in data["records"])


def test_write_doris_failure_degrade(client, model_row):
    model_id, _ = model_row
    resp = client.post("/api/v1/ml/inference/predict", json={
        "modelId": model_id,
        "features": [{"x1": 1.0, "x2": 1.0, "product_id": 1001, "forecast_date": "2026-12-14"}],
        "writeToDoris": True,
    })
    assert resp.status_code == 200
    data = resp.json()["data"]
    # Doris 不可达：降级不阻断，预测结果仍返回
    assert data["dorisWritten"] is False
    assert data["dorisError"]
    assert abs(data["predictions"][0] - 6.0) < 0.5


def test_write_doris_missing_keys(client, model_row):
    model_id, _ = model_row
    resp = client.post("/api/v1/ml/inference/predict", json={
        "modelId": model_id, "features": [{"x1": 1.0, "x2": 1.0}], "writeToDoris": True,
    })
    data = resp.json()["data"]
    assert data["dorisWritten"] is False
    assert "product_id" in data["dorisError"]


def test_missing_model(client):
    resp = client.post("/api/v1/ml/inference/predict", json={
        "modelId": 99999, "features": [{"x1": 1.0}],
    })
    assert resp.status_code == 404
    assert resp.json()["code"] == 40400


def test_no_selector(client):
    resp = client.post("/api/v1/ml/inference/predict", json={"features": [{"x1": 1.0}]})
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_empty_features(client, model_row):
    model_id, _ = model_row
    resp = client.post("/api/v1/ml/inference/predict", json={"modelId": model_id, "features": []})
    assert resp.status_code == 400
    assert resp.json()["code"] == 40000


def test_auth_required(client, model_row):
    model_id, _ = model_row
    resp = client.post("/api/v1/ml/inference/predict",
                       json={"modelId": model_id, "features": [{"x1": 1.0}]},
                       headers={"Authorization": ""})
    assert resp.status_code == 401
    assert resp.json()["code"] == 40100


def test_health(client):
    resp = client.get("/health", headers={"Authorization": ""})
    assert resp.status_code == 200
    assert resp.json()["data"]["service"] == "model-serving"