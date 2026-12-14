"""混合检索融合：RRF（Reciprocal Rank Fusion）。

向量检索与关键词检索分数量纲不同，用排名倒数融合，避免分数不可比问题。
"""
from __future__ import annotations

from typing import List

from vectorstore.base import SearchHit


def rrf_fusion(vector_hits: List[SearchHit], keyword_hits: List[SearchHit],
               k: int = 60, vector_weight: float = 1.0,
               keyword_weight: float = 1.0) -> List[SearchHit]:
    """RRF 融合：score = Σ weight / (k + rank)。

    按 id 去重；保留向量检索的原始相似度（metadata["vector_score"]）供阈值判断。
    """
    fused: dict = {}
    for weight, hits in ((vector_weight, vector_hits), (keyword_weight, keyword_hits)):
        for rank, hit in enumerate(hits):
            entry = fused.get(hit.id)
            if entry is None:
                meta = dict(hit.metadata)
                meta["vector_score"] = hit.score if weight == vector_weight else None
                entry = SearchHit(id=hit.id, score=0.0, content=hit.content, metadata=meta)
                fused[hit.id] = entry
            entry.score += weight / (k + rank + 1)
            if weight == vector_weight:
                entry.metadata["vector_score"] = hit.score
    ordered = sorted(fused.values(), key=lambda h: h.score, reverse=True)
    return ordered
