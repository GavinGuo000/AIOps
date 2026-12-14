"""内存向量存储：测试/开发降级实现（完整实现统一接口）。

余弦相似度纯 Python 计算；关键词检索为大小写不敏感子串匹配。
生产环境请使用 pgvector（默认）或 milvus。
"""
from __future__ import annotations

import threading
import uuid
from typing import Dict, List, Optional

from .base import (
    BaseVectorStore, SearchHit, VectorItem, VectorStoreError, cosine_similarity,
)


class InMemoryVectorStore(BaseVectorStore):
    """进程内向量存储（线程安全）。"""

    provider = "memory"

    def __init__(self, dim: int = 768):
        self.dim = dim
        self._collections: Dict[str, Dict[str, VectorItem]] = {}
        self._lock = threading.Lock()

    def create_collection(self, name: str, dim: int,
                          metadata: Optional[dict] = None) -> None:
        if dim != self.dim:
            raise VectorStoreError(f"集合维度 {dim} 与配置维度 {self.dim} 不一致")
        with self._lock:
            self._collections.setdefault(str(name), {})

    def drop_collection(self, name: str) -> None:
        with self._lock:
            self._collections.pop(str(name), None)

    def list_collections(self) -> List[str]:
        with self._lock:
            return sorted(self._collections.keys())

    def _match(self, item: VectorItem, filter: Optional[Dict]) -> bool:
        for key, value in (filter or {}).items():
            if item.metadata.get(key) != value:
                return False
        return True

    def insert(self, collection: str, items: List[VectorItem]) -> int:
        with self._lock:
            bucket = self._collections.setdefault(str(collection), {})
            for item in items:
                if len(item.vector) != self.dim:
                    raise VectorStoreError(
                        f"向量维度 {len(item.vector)} 与配置维度 {self.dim} 不一致")
                item_id = str(item.id) if item.id else uuid.uuid4().hex
                bucket[item_id] = VectorItem(
                    id=item_id, vector=list(item.vector),
                    content=item.content, metadata=dict(item.metadata or {}),
                )
            return len(items)

    def delete(self, collection: str, ids: Optional[List[str]] = None,
               filter: Optional[Dict] = None) -> int:
        if not ids and not filter:
            raise VectorStoreError("delete 需要 ids 或 filter 至少一个")
        removed = 0
        with self._lock:
            bucket = self._collections.get(str(collection), {})
            for item_id in list(bucket.keys()):
                item = bucket[item_id]
                hit_by_id = ids is not None and item_id in {str(i) for i in ids}
                hit_by_filter = filter is not None and self._match(item, filter)
                if hit_by_id or hit_by_filter:
                    del bucket[item_id]
                    removed += 1
        return removed

    def search(self, collection: str, query_vector: List[float], top_k: int = 5,
               filter: Optional[Dict] = None,
               score_threshold: Optional[float] = None) -> List[SearchHit]:
        if len(query_vector) != self.dim:
            raise VectorStoreError(
                f"查询向量维度 {len(query_vector)} 与配置维度 {self.dim} 不一致")
        with self._lock:
            bucket = self._collections.get(str(collection), {})
            hits = []
            for item_id, item in bucket.items():
                if not self._match(item, filter):
                    continue
                score = cosine_similarity(query_vector, item.vector)
                if score_threshold is not None and score < score_threshold:
                    continue
                hits.append(SearchHit(id=item_id, score=score,
                                      content=item.content,
                                      metadata=dict(item.metadata)))
        hits.sort(key=lambda h: h.score, reverse=True)
        return hits[:top_k]

    def keyword_search(self, collection: str, query: str, top_k: int = 5,
                       filter: Optional[Dict] = None) -> List[SearchHit]:
        needle = query.lower()
        with self._lock:
            bucket = self._collections.get(str(collection), {})
            hits = []
            for item_id, item in bucket.items():
                if not self._match(item, filter):
                    continue
                if needle and needle in item.content.lower():
                    hits.append(SearchHit(id=item_id, score=0.0,
                                          content=item.content,
                                          metadata=dict(item.metadata)))
        return hits[:top_k]

    def count(self, collection: str, filter: Optional[Dict] = None) -> int:
        with self._lock:
            bucket = self._collections.get(str(collection), {})
            return sum(1 for item in bucket.values() if self._match(item, filter))
