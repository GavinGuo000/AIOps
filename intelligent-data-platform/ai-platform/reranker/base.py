"""Reranker 统一接口与候选数据结构。"""
from __future__ import annotations

import abc
from dataclasses import dataclass, field
from typing import List, Optional


class RerankError(Exception):
    """重排异常。"""


@dataclass
class RerankCandidate:
    """重排候选：id + 文本 + 分数 + 元数据。"""

    id: str
    content: str
    score: float = 0.0
    metadata: dict = field(default_factory=dict)


class BaseReranker(abc.ABC):
    """重排统一接口：输入候选列表，输出按相关性降序的 top_n。"""

    provider: str = "base"

    @abc.abstractmethod
    def rerank(self, query: str, candidates: List[RerankCandidate],
               top_n: Optional[int] = None) -> List[RerankCandidate]:
        """重排。实现不得修改入参列表本身（返回新列表）。"""

    def _truncate(self, candidates: List[RerankCandidate],
                  top_n: Optional[int]) -> List[RerankCandidate]:
        if top_n is None or top_n <= 0:
            return candidates
        return candidates[:top_n]
