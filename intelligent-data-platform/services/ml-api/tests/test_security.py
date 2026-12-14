"""认证/traceId/统一响应/健康检查测试。"""

from __future__ import annotations

from app.core.security import create_token, decode_token
from app.core.response import ApiError


def test_health_no_auth(client):
    resp = client.get("/health", headers={"Authorization": ""})
    assert resp.status_code == 200
    body = resp.json()
    assert body["code"] == 200
    assert body["data"]["status"] == "ok"
    assert body["data"]["service"] == "ml-api"
    assert "traceId" in body and "timestamp" in body


def test_missing_token(client):
    resp = client.get("/api/v1/ml/algorithms", headers={"Authorization": ""})
    assert resp.status_code == 401
    assert resp.json()["code"] == 40100


def test_invalid_token(client):
    resp = client.get("/api/v1/ml/algorithms", headers={"Authorization": "Bearer abc.def.ghi"})
    assert resp.status_code == 401
    assert resp.json()["code"] == 40100


def test_expired_token(client):
    token = create_token(1, "admin", ["admin"], expire_minutes=-1)
    resp = client.get("/api/v1/ml/algorithms", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 401
    assert resp.json()["code"] == 40100


def test_tampered_token(client):
    token = create_token(1, "admin", ["admin"])
    payload = token.split(".")[1]
    tampered = token.replace(payload, payload[:-2] + ("AA" if payload[-2:] != "AA" else "BB"))
    resp = client.get("/api/v1/ml/algorithms", headers={"Authorization": f"Bearer {tampered}"})
    assert resp.status_code == 401


def test_valid_token_and_trace_header(client):
    resp = client.get("/api/v1/ml/algorithms")
    assert resp.status_code == 200
    assert resp.headers.get("X-Trace-Id")
    assert resp.json()["traceId"] == resp.headers["X-Trace-Id"]


def test_custom_trace_id_echo(client):
    resp = client.get("/health", headers={"X-Trace-Id": "my-trace-123"})
    assert resp.headers["X-Trace-Id"] == "my-trace-123"
    assert resp.json()["traceId"] == "my-trace-123"


def test_decode_token_payload():
    token = create_token(7, "alice", ["ml:training:create"])
    payload = decode_token(token)
    assert payload["sub"] == "7"
    assert payload["username"] == "alice"
    assert payload["roles"] == ["ml:training:create"]


def test_metrics_endpoint(client):
    client.get("/api/v1/ml/algorithms")
    resp = client.get("/metrics", headers={"Authorization": ""})
    assert resp.status_code == 200
    assert b"idap_http_requests_total" in resp.content