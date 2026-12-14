"""向量存储工厂：pgvector（默认）| milvus | memory（测试）。"""
from __future__ import annotations

import os
from typing import Optional

from .base import BaseVectorStore, VectorStoreError
from .memory import InMemoryVectorStore


def create_vectorstore(provider: Optional[str] = None, dim: Optional[int] = None,
                       **kwargs) -> BaseVectorStore:
    """创建向量存储实例。

    provider 缺省读 VECTOR_STORE（默认 pgvector）。
    pgvector 需要传入 engine（SQLAlchemy Engine）；
    milvus 读 MILVUS_HOST/MILVUS_PORT；memory 仅用于测试。
    """
    name = (provider or os.environ.get("VECTOR_STORE", "pgvector")).strip().lower()
    expected_dim = int(dim if dim is not None else os.environ.get("EMBEDDING_DIM", "768"))
    if name == "pgvector":
        from .pgvector import PgVectorStore
        engine = kwargs.pop("engine", None)
        if engine is None:
            raise VectorStoreError("pgvector 实现需要传入 SQLAlchemy engine")
        return PgVectorStore(engine=engine, dim=expected_dim, **kwargs)
    if name == "milvus":
        from .milvus import MilvusVectorStore
        return MilvusVectorStore(dim=expected_dim, **kwargs)
    if name == "memory":
        return InMemoryVectorStore(dim=expected_dim)
    raise VectorStoreError(f"未知向量存储: {name}，可选: pgvector | milvus | memory")
