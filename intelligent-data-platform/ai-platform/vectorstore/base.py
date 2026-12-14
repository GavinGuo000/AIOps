"""向量存储统一接口。

业务代码（RAG/知识库/Agent）只依赖 BaseVectorStore，
不得绑定 pgvector / milvus 等具体实现（工程契约 §10）。

约定：
- collection：逻辑集合名。pgvector 实现中对应知识库 id（ai_document_chunk.kb_id 分区）；
  milvus 实现中对应真实 Collection。
- score：统一为相似度（越大越相似，余弦相似度 ∈ [-1, 1]）。
- filter：元数据等值过滤字典，如 {"document_id": 3}；
  pgvector 中 kb_id/document_id 映射为实体列，其余键走 metadata JSONB 包含匹配；
  milvus 中映射为 metadata JSON 字段表达式。
"""
from __future__ import annotations

import abc
from dataclasses import dataclass, field
from typing import Dict, List, Optional


class VectorStoreError(Exception):
    """向量存储基础异常。"""


class VectorStoreConnectionError(VectorStoreError):
    """向量存储不可达（对应 50300）。"""


@dataclass
class VectorItem:
    """待写入向量记录。id 为空时由存储分配。"""

    id: Optional[str]
    vector: List[float]
    content: str
    metadata: dict = field(default_factory=dict)


@dataclass
class SearchHit:
    """检索命中。score 为相似度（越大越相似）。"""

    id: str
    score: float
    content: str
    metadata: dict = field(default_factory=dict)


def cosine_similarity(a: List[float], b: List[float]) -> float:
    """纯 Python 余弦相似度（零向量返回 0）。"""
    dot = sum(x * y for x, y in zip(a, b))
    na = sum(x * x for x in a) ** 0.5
    nb = sum(y * y for y in b) ** 0.5
    if na == 0 or nb == 0:
        return 0.0
    return dot / (na * nb)


class BaseVectorStore(abc.ABC):
    """向量存储统一接口。"""

    provider: str = "base"

    @abc.abstractmethod
    def create_collection(self, name: str, dim: int,
                          metadata: Optional[dict] = None) -> None:
        """创建集合（幂等）。维度与存储配置不符时抛 VectorStoreError。"""

    @abc.abstractmethod
    def drop_collection(self, name: str) -> None:
        """删除集合（pgvector 实现为逻辑删除该分区全部记录）。"""

    @abc.abstractmethod
    def list_collections(self) -> List[str]:
        """列出集合。"""

    @abc.abstractmethod
    def insert(self, collection: str, items: List[VectorItem]) -> int:
        """批量插入，返回写入条数。"""

    @abc.abstractmethod
    def delete(self, collection: str, ids: Optional[List[str]] = None,
               filter: Optional[Dict] = None) -> int:
        """按 id 或元数据过滤删除，返回删除条数。ids/filter 至少给一个。"""

    @abc.abstractmethod
    def search(self, collection: str, query_vector: List[float], top_k: int = 5,
               filter: Optional[Dict] = None,
               score_threshold: Optional[float] = None) -> List[SearchHit]:
        """向量相似度检索（降序），可按阈值过滤。"""

    @abc.abstractmethod
    def keyword_search(self, collection: str, query: str, top_k: int = 5,
                       filter: Optional[Dict] = None) -> List[SearchHit]:
        """关键词检索（pgvector 用 PG 全文+ILIKE 回退；milvus 用 like 表达式）。"""

    @abc.abstractmethod
    def count(self, collection: str, filter: Optional[Dict] = None) -> int:
        """统计记录数。"""

    def close(self) -> None:
        """释放连接（默认无操作）。"""
