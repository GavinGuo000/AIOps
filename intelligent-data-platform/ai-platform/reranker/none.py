"""none 重排器：直通（保留融合检索原始排序）。"""
from __future__ import annotations

from typing import List, Optional

from .base import BaseReranker, RerankCandidate


class NoneReranker(BaseReranker):
    """不做重排，按原分数降序返回。"""

    provider = "none"

    def rerank(self, query: str, candidates: List[RerankCandidate],
               top_n: Optional[int] = None) -> List[RerankCandidate]:
        ordered = sorted(candidates, key=lambda c: c.score, reverse=True)
        return self._truncate(ordered, top_n)
