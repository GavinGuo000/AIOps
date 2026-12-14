"""向量存储包：统一接口 + pgvector（默认）/ milvus / memory 实现。"""
from .base import (
    BaseVectorStore, SearchHit, VectorItem, VectorStoreError,
    VectorStoreConnectionError, cosine_similarity,
)
from .factory import create_vectorstore
from .memory import InMemoryVectorStore

__all__ = [
    "BaseVectorStore", "SearchHit", "VectorItem", "VectorStoreError",
    "VectorStoreConnectionError", "cosine_similarity",
    "create_vectorstore", "InMemoryVectorStore",
]
