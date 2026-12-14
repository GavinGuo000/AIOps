"""应用级集成测试（需完整依赖，CI/Docker 运行；本地缺依赖自动跳过）。

验证契约降级路径：
- 启动不连库：PostgreSQL 指向拒绝连接端口，/health 仍 200 且 db.connected=False；
- 无 Token → 401/40100；有 Token 访问 DB 接口 → 503/50300；
- X-Trace-Id 合法透传 / 非法重新生成；X-User-Id 与 sub 不一致 → 403/40300；
- 请求体校验失败 → 400/40000（data.errors）。
"""
from __future__ import annotations

import os
import re
import unittest

try:
    import fastapi  # noqa: F401
    import httpx  # noqa: F401
    import pgvector  # noqa: F401
    import prometheus_client  # noqa: F401
    import psycopg2  # noqa: F401
    import pydantic  # noqa: F401
    import sqlalchemy  # noqa: F401
    import sqlglot  # noqa: F401
    from fastapi.testclient import TestClient

    _DEPS_OK = True
except ImportError:
    _DEPS_OK = False

TEST_SECRET = "ai-api-test-secret-0123456789abcdef0123456789"


@unittest.skipUnless(_DEPS_OK, "缺少 fastapi/sqlalchemy/httpx/pgvector/psycopg2/"
                               "prometheus_client/sqlglot/pydantic，应用级测试跳过")
class AppTest(unittest.TestCase):
    """统一响应/认证/链路/降级路径。"""

    @classmethod
    def setUpClass(cls):
        # 必须在导入 app.main 前注入环境（create_app 在模块导入时执行）
        os.environ["JWT_SECRET"] = TEST_SECRET
        os.environ["POSTGRES_HOST"] = "127.0.0.1"
        os.environ["POSTGRES_PORT"] = "1"  # 拒绝连接端口
        os.environ["DB_CONNECT_TIMEOUT"] = "1"
        os.environ["APP_ENV"] = "test"
        from app.core.db import reset_engine
        from app.core.security import issue_token

        reset_engine()
        from app.main import app

        cls.client = TestClient(app)
        cls.token = issue_token("u1", "alice", ["user"], TEST_SECRET)

    @classmethod
    def tearDownClass(cls):
        from app.core.db import reset_engine

        cls.client.close()
        reset_engine()

    def _auth(self, **extra) -> dict:
        headers = {"Authorization": f"Bearer {self.token}"}
        headers.update(extra)
        return headers

    def test_health_without_db(self):
        resp = self.client.get("/health")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["service"], "ai-api")
        self.assertFalse(body["components"]["db"]["connected"])
        self.assertIn("vector_store", body["components"])
        self.assertIn("llm", body["components"])
        self.assertIn("doris", body["components"])

    def test_unauthorized(self):
        resp = self.client.get("/api/v1/models")
        self.assertEqual(resp.status_code, 401)
        body = resp.json()
        self.assertEqual(body["code"], 40100)
        self.assertEqual(set(body.keys()),
                         {"code", "message", "data", "timestamp", "traceId"})

    def test_db_unavailable_maps_50300(self):
        resp = self.client.get("/api/v1/models", headers=self._auth())
        self.assertEqual(resp.status_code, 503)
        self.assertEqual(resp.json()["code"], 50300)

    def test_trace_id_passthrough(self):
        resp = self.client.get("/api/v1/models",
                               headers={"X-Trace-Id": "test-trace-123"})
        self.assertEqual(resp.headers.get("X-Trace-Id"), "test-trace-123")
        self.assertEqual(resp.json()["traceId"], "test-trace-123")

    def test_invalid_trace_id_regenerated(self):
        resp = self.client.get("/api/v1/models",
                               headers={"X-Trace-Id": "bad trace id!"})
        trace_id = resp.headers.get("X-Trace-Id", "")
        self.assertRegex(trace_id, r"^[0-9a-f]{32}$")
        self.assertEqual(resp.json()["traceId"], trace_id)

    def test_forwarded_user_mismatch(self):
        resp = self.client.get("/api/v1/models",
                               headers=self._auth(**{"X-User-Id": "u2"}))
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(resp.json()["code"], 40300)

    def test_validation_error_maps_40000(self):
        resp = self.client.post("/api/v1/models", headers=self._auth(), json={})
        self.assertEqual(resp.status_code, 400)
        body = resp.json()
        self.assertEqual(body["code"], 40000)
        self.assertIsInstance(body["data"]["errors"], list)

    def test_metrics_exposed(self):
        self.client.get("/health")
        resp = self.client.get("/metrics")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("ai_api_requests_total", resp.text)


if __name__ == "__main__":
    unittest.main()