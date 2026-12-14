"""Embedding 统一接口：单条/批量向量化、维度校验、版本管理。"""
from __future__ import annotations

import abc
import math
from dataclasses import dataclass
from typing import List, Optional


class EmbeddingError(Exception):
    """Embedding 基础异常。"""


class EmbeddingConnectionError(EmbeddingError):
    """服务不可达（对应 50300）。"""


class EmbeddingDimensionError(EmbeddingError):
    """向量维度与配置不一致。"""


@dataclass
class EmbeddingResult:
    """向量化结果（含模型与版本信息，用于版本管理）。"""

    vectors: List[List[float]]
    model: str
    provider: str
    version: str
    dim: int
    latency_ms: int = 0


def l2_normalize(vec: List[float]) -> List[float]:
    """L2 归一化（余弦检索前置处理）。"""
    norm = math.sqrt(sum(x * x for x in vec))
    if norm == 0:
        return list(vec)
    return [x / norm for x in vec]


def validate_dim(vectors: List[List[float]], expected_dim: int) -> None:
    """维度校验：任何一条向量维度不符即抛异常。"""
    for i, vec in enumerate(vectors):
        if len(vec) != expected_dim:
            raise EmbeddingDimensionError(
                f"第 {i} 条向量维度 {len(vec)} 与配置维度 {expected_dim} 不一致")


class BaseEmbedder(abc.ABC):
    """Embedding 统一接口。业务代码只依赖本接口。"""

    provider: str = "base"

    def __init__(self, model: str, dim: int, version: str = "v1",
                 batch_size: int = 16, timeout_seconds: int = 60):
        self.model = model
        self.dim = dim
        self.version = version
        self.batch_size = max(1, batch_size)
        self.timeout_seconds = timeout_seconds

    @abc.abstractmethod
    def _embed_batch_raw(self, texts: List[str]) -> List[List[float]]:
        """供应商原始批量实现（子类负责）。"""

    def embed_text(self, text: str) -> List[float]:
        """单文本向量化（含维度校验）。"""
        return self.embed_batch([text])[0]

    def embed_batch(self, texts: List[str]) -> List[List[float]]:
        """批量文本向量化：按 batch_size 分批，逐批维度校验。"""
        if not texts:
            return []
        vectors: List[List[float]] = []
        for i in range(0, len(texts), self.batch_size):
            batch = texts[i:i + self.batch_size]
            raw = self._embed_batch_raw(batch)
            if len(raw) != len(batch):
                raise EmbeddingError(
                    f"返回向量数 {len(raw)} 与输入文本数 {len(batch)} 不一致")
            validate_dim(raw, self.dim)
            vectors.extend(raw)
        return vectors

    def embed_with_info(self, texts: List[str]) -> EmbeddingResult:
        """批量向量化并返回模型/版本元信息。"""
        import time
        start = time.perf_counter()
        vectors = self.embed_batch(texts)
        return EmbeddingResult(
            vectors=vectors, model=self.model, provider=self.provider,
            version=self.version, dim=self.dim,
            latency_ms=int((time.perf_counter() - start) * 1000),
        )

    def validate_vector(self, vector: List[float]) -> bool:
        """校验外部传入向量维度是否匹配当前配置。"""
        return len(vector) == self.dim

    @abc.abstractmethod
    def health_check(self) -> bool:
        """连通性探测。"""

    def close(self) -> None:
        """释放连接（默认无操作）。"""
