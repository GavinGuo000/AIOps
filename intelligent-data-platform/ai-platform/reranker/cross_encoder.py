"""Cross-Encoder 重排器：调用远程 rerank API（Jina/Cohere/TEI 兼容格式）。

无 GPU 环境不在本地加载 cross-encoder 模型，而是调用远程推理服务：
POST {RERANKER_BASE_URL}/rerank  body={model, query, documents, top_n}
响应 results=[{index, relevance_score}]。
密钥从环境变量 RERANKER_API_KEY 读取（可为空，视服务而定）。
"""
from __future__ import annotations

import os
from typing import List, Optional

import httpx

from .base import BaseReranker, RerankCandidate, RerankError


class CrossEncoderReranker(BaseReranker):
    """远程 cross-encoder rerank 服务实现。"""

    provider = "cross_encoder"

    def __init__(self, base_url: Optional[str] = None, model: Optional[str] = None,
                 api_key: Optional[str] = None, timeout_seconds: int = 30,
                 client: Optional[httpx.Client] = None):
        self.base_url = (base_url or os.environ.get("RERANKER_BASE_URL", "")).rstrip("/")
        self.model = model or os.environ.get("RERANKER_MODEL", "bge-reranker-v2-m3")
        self.api_key = api_key if api_key is not None else os.environ.get("RERANKER_API_KEY", "")
        self._client = client or httpx.Client(timeout=timeout_seconds)

    def rerank(self, query: str, candidates: List[RerankCandidate],
               top_n: Optional[int] = None) -> List[RerankCandidate]:
        if not candidates:
            return []
        if not self.base_url:
            raise RerankError("未配置 RERANKER_BASE_URL，无法使用 cross_encoder 重排")
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        payload = {
            "model": self.model,
            "query": query,
            "documents": [c.content for c in candidates],
            "top_n": top_n if top_n and top_n > 0 else len(candidates),
        }
        try:
            resp = self._client.post(f"{self.base_url}/rerank", json=payload, headers=headers)
        except httpx.HTTPError as exc:
            raise RerankError(f"rerank 服务连接失败: {exc}") from exc
        if resp.status_code != 200:
            raise RerankError(f"rerank 返回错误 {resp.status_code}: {resp.text[:300]}")
        try:
            results = resp.json()["results"]
        except (ValueError, KeyError, TypeError) as exc:
            raise RerankError(f"rerank 响应非法: {exc}") from exc
        scored: List[RerankCandidate] = []
        for item in results:
            idx = int(item["index"])
            if 0 <= idx < len(candidates):
                cand = candidates[idx]
                scored.append(RerankCandidate(
                    id=cand.id, content=cand.content,
                    score=float(item.get("relevance_score", 0.0)),
                    metadata=dict(cand.metadata),
                ))
        scored.sort(key=lambda c: c.score, reverse=True)
        return self._truncate(scored, top_n)

    def close(self) -> None:
        self._client.close()
