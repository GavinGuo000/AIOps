"""OpenAI 兼容 Embedding 实现（POST /embeddings，input 数组批量）。

密钥从环境变量读取（默认 OPENAI_COMPATIBLE_API_KEY）。
"""
from __future__ import annotations

import os
from typing import List, Optional

import httpx

from .base import BaseEmbedder, EmbeddingConnectionError, EmbeddingError, l2_normalize


class OpenAICompatibleEmbedder(BaseEmbedder):
    """OpenAI 兼容 Embedding 供应商。"""

    provider = "openai_compatible"

    def __init__(self, model: Optional[str] = None, base_url: Optional[str] = None,
                 api_key: Optional[str] = None,
                 api_key_env: str = "OPENAI_COMPATIBLE_API_KEY",
                 dim: int = 768, version: str = "v1", batch_size: int = 16,
                 timeout_seconds: int = 60, client: Optional[httpx.Client] = None):
        super().__init__(
            model=model or os.environ.get("EMBEDDING_MODEL", ""),
            dim=dim, version=version, batch_size=batch_size,
            timeout_seconds=timeout_seconds,
        )
        self.base_url = (base_url or os.environ.get("OPENAI_COMPATIBLE_BASE_URL", "")).rstrip("/")
        self.api_key = api_key if api_key is not None else os.environ.get(api_key_env, "")
        self.api_key_env = api_key_env
        self._client = client or httpx.Client(timeout=timeout_seconds)

    def _embed_batch_raw(self, texts: List[str]) -> List[List[float]]:
        if not self.base_url or not self.model:
            raise EmbeddingConnectionError("未配置 OPENAI_COMPATIBLE_BASE_URL / EMBEDDING_MODEL")
        if not self.api_key:
            raise EmbeddingError(f"缺少 API Key：请设置环境变量 {self.api_key_env}")
        try:
            resp = self._client.post(
                f"{self.base_url}/embeddings",
                json={"model": self.model, "input": texts},
                headers={"Authorization": f"Bearer {self.api_key}"},
            )
        except httpx.TimeoutException as exc:
            raise EmbeddingError(f"Embedding 超时: {exc}") from exc
        except httpx.HTTPError as exc:
            raise EmbeddingConnectionError(f"Embedding 连接失败: {exc}") from exc
        if resp.status_code in (401, 403):
            raise EmbeddingError(f"Embedding 认证失败 {resp.status_code}")
        if resp.status_code != 200:
            raise EmbeddingError(f"Embedding 返回错误 {resp.status_code}: {resp.text[:300]}")
        try:
            data = resp.json()["data"]
            # 按 index 排序，保证与输入顺序一致
            ordered = sorted(data, key=lambda d: d.get("index", 0))
            vectors = [[float(x) for x in item["embedding"]] for item in ordered]
        except (ValueError, KeyError, TypeError) as exc:
            raise EmbeddingError(f"Embedding 响应非法: {exc}") from exc
        return [l2_normalize(v) for v in vectors]

    def health_check(self) -> bool:
        if not self.base_url:
            return False
        try:
            resp = self._client.get(
                f"{self.base_url}/models",
                headers={"Authorization": f"Bearer {self.api_key}"}, timeout=5)
            return resp.status_code == 200
        except httpx.HTTPError:
            return False

    def close(self) -> None:
        self._client.close()
