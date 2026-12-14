"""Ollama Embedding 实现（/api/embeddings，逐条调用后组批）。"""
from __future__ import annotations

import os
import time
from typing import List, Optional

import httpx

from .base import (
    BaseEmbedder, EmbeddingConnectionError, EmbeddingError, l2_normalize,
)

DEFAULT_OLLAMA_BASE_URL = "http://ollama:11434"
DEFAULT_EMBEDDING_MODEL = "nomic-embed-text"


class OllamaEmbedder(BaseEmbedder):
    """Ollama Embedding 供应商。"""

    provider = "ollama"

    def __init__(self, model: Optional[str] = None, base_url: Optional[str] = None,
                 dim: int = 768, version: str = "v1", batch_size: int = 16,
                 timeout_seconds: int = 60, client: Optional[httpx.Client] = None):
        super().__init__(
            model=model or os.environ.get("EMBEDDING_MODEL", DEFAULT_EMBEDDING_MODEL),
            dim=dim, version=version, batch_size=batch_size,
            timeout_seconds=timeout_seconds,
        )
        self.base_url = (base_url or os.environ.get("OLLAMA_BASE_URL", DEFAULT_OLLAMA_BASE_URL)).rstrip("/")
        self._client = client or httpx.Client(timeout=timeout_seconds)

    def _embed_batch_raw(self, texts: List[str]) -> List[List[float]]:
        vectors: List[List[float]] = []
        for text in texts:
            try:
                resp = self._client.post(
                    f"{self.base_url}/api/embeddings",
                    json={"model": self.model, "prompt": text},
                )
            except httpx.TimeoutException as exc:
                raise EmbeddingError(f"Ollama Embedding 超时: {exc}") from exc
            except httpx.HTTPError as exc:
                raise EmbeddingConnectionError(f"Ollama Embedding 连接失败: {exc}") from exc
            if resp.status_code != 200:
                raise EmbeddingError(
                    f"Ollama Embedding 返回错误 {resp.status_code}: {resp.text[:300]}")
            try:
                vec = resp.json()["embedding"]
            except (ValueError, KeyError, TypeError) as exc:
                raise EmbeddingError(f"Ollama Embedding 响应非法: {exc}") from exc
            vectors.append(l2_normalize([float(x) for x in vec]))
        return vectors

    def health_check(self) -> bool:
        try:
            return self._client.get(f"{self.base_url}/api/tags", timeout=5).status_code == 200
        except httpx.HTTPError:
            return False

    def close(self) -> None:
        self._client.close()
