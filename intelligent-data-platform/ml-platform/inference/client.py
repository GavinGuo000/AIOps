"""model-serving 推理服务 HTTP 客户端（供训练器/示例/其他服务调用）。

契约 §5 统一响应：解析 R 包装，code!=200 时抛异常；连接失败抛 ServiceUnavailableError。
"""

from __future__ import annotations

import logging

import httpx

from .. import env
from ..exceptions import MlPlatformError, ServiceUnavailableError

logger = logging.getLogger(__name__)


class ModelServingClient:
    """model-serving(8003) 客户端。"""

    def __init__(self, base_url: str | None = None, token: str | None = None,
                 user_id: str | None = None, timeout: float = 30.0):
        self.base_url = (base_url or env.env("MODEL_SERVING_BASE_URL", "http://model-serving:8003")).rstrip("/")
        self.token = token
        self.user_id = user_id
        self.timeout = timeout

    def _headers(self) -> dict:
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if self.user_id:
            headers["X-User-Id"] = str(self.user_id)
        return headers

    def _request(self, method: str, path: str, json_body: dict | None = None) -> dict:
        url = f"{self.base_url}{path}"
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.request(method, url, json=json_body, headers=self._headers())
        except httpx.HTTPError as exc:
            raise ServiceUnavailableError(f"model-serving 连接失败({url}): {exc}") from exc
        try:
            body = resp.json()
        except ValueError as exc:
            raise MlPlatformError(f"model-serving 响应非 JSON: HTTP {resp.status_code}") from exc
        if body.get("code") != 200:
            raise MlPlatformError(f"model-serving 业务错误: code={body.get('code')} message={body.get('message')}")
        return body.get("data") or {}

    def health(self) -> dict:
        """健康检查。"""
        return self._request("GET", "/health")

    def list_models(self) -> list:
        """已加载模型列表。"""
        data = self._request("GET", "/api/v1/ml/models")
        return data.get("records", data if isinstance(data, list) else [])

    def predict(self, features: list, model_id: int | None = None,
                model_name: str | None = None, model_version: str | None = None,
                write_to_doris: bool = False) -> dict:
        """在线预测。features: list[dict] 或 list[list]。"""
        body: dict = {"features": features, "writeToDoris": write_to_doris}
        if model_id is not None:
            body["modelId"] = model_id
        if model_name:
            body["modelName"] = model_name
        if model_version:
            body["modelVersion"] = model_version
        return self._request("POST", "/api/v1/ml/inference/predict", body)

    def batch(self, features: list, model_id: int | None = None,
              model_name: str | None = None, model_version: str | None = None,
              write_to_doris: bool = False) -> dict:
        """批量预测。"""
        body: dict = {"features": features, "writeToDoris": write_to_doris}
        if model_id is not None:
            body["modelId"] = model_id
        if model_name:
            body["modelName"] = model_name
        if model_version:
            body["modelVersion"] = model_version
        return self._request("POST", "/api/v1/ml/inference/batch", body)
