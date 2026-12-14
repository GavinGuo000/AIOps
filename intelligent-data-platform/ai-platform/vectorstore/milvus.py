"""Milvus 向量存储实现（pymilvus 2.4.0，可选 profile）。

Collection schema：
- id: VARCHAR(64) 主键
- vector: FLOAT_VECTOR(dim)，COSINE 度量
- content: VARCHAR(65535)
- metadata: JSON（元数据过滤走 metadata["key"] 表达式）
"""
from __future__ import annotations

import json
import logging
import os
from typing import Dict, List, Optional

from .base import (
    BaseVectorStore, SearchHit, VectorItem, VectorStoreConnectionError,
    VectorStoreError,
)

logger = logging.getLogger(__name__)


def _escape_like(text: str) -> str:
    """转义 Milvus like 表达式中的特殊字符。"""
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("%", "\\%")


class MilvusVectorStore(BaseVectorStore):
    """基于 pymilvus 的向量存储。"""

    provider = "milvus"

    def __init__(self, host: Optional[str] = None, port: Optional[int] = None,
                 dim: int = 768, alias: str = "default"):
        # 延迟导入：默认 pgvector 场景不强制加载 pymilvus
        try:
            from pymilvus import (
                Collection, CollectionSchema, DataType, FieldSchema, connections,
                utility,
            )
        except ImportError as exc:
            raise VectorStoreError("milvus 实现需要安装 pymilvus==2.4.0") from exc
        self._milvus = {
            "Collection": Collection, "CollectionSchema": CollectionSchema,
            "DataType": DataType, "FieldSchema": FieldSchema,
            "connections": connections, "utility": utility,
        }
        self.host = host or os.environ.get("MILVUS_HOST", "milvus")
        self.port = int(port if port is not None else os.environ.get("MILVUS_PORT", "19530"))
        self.dim = dim
        self.alias = alias
        self._connect()

    def _connect(self) -> None:
        try:
            self._milvus["connections"].connect(
                alias=self.alias, host=self.host, port=self.port, timeout=10)
        except Exception as exc:
            raise VectorStoreConnectionError(f"Milvus 连接失败: {exc}") from exc

    def _get_collection(self, name: str):
        utility = self._milvus["utility"]
        Collection = self._milvus["Collection"]
        try:
            if not utility.has_collection(name, using=self.alias):
                raise VectorStoreError(f"Milvus collection 不存在: {name}")
            return Collection(name, using=self.alias)
        except VectorStoreError:
            raise
        except Exception as exc:
            raise VectorStoreConnectionError(f"Milvus 不可达: {exc}") from exc

    def _filter_expr(self, filter: Optional[Dict]) -> str:
        """元数据等值过滤 → Milvus JSON 字段表达式。"""
        parts = []
        for key, value in (filter or {}).items():
            literal = json.dumps(value, ensure_ascii=False)
            parts.append(f'metadata["{key}"] == {literal}')
        return " and ".join(parts)

    # ---- 接口实现 ----
    def create_collection(self, name: str, dim: int,
                          metadata: Optional[dict] = None) -> None:
        if dim != self.dim:
            raise VectorStoreError(
                f"集合维度 {dim} 与配置维度 {self.dim} 不一致")
        utility = self._milvus["utility"]
        DataType = self._milvus["DataType"]
        FieldSchema = self._milvus["FieldSchema"]
        CollectionSchema = self._milvus["CollectionSchema"]
        Collection = self._milvus["Collection"]
        try:
            if utility.has_collection(name, using=self.alias):
                return
            fields = [
                FieldSchema(name="id", dtype=DataType.VARCHAR,
                            is_primary=True, max_length=64),
                FieldSchema(name="vector", dtype=DataType.FLOAT_VECTOR, dim=dim),
                FieldSchema(name="content", dtype=DataType.VARCHAR, max_length=65535),
                FieldSchema(name="metadata", dtype=DataType.JSON),
            ]
            schema = CollectionSchema(fields=fields, description="IDAP 向量集合")
            col = Collection(name, schema=schema, using=self.alias)
            col.create_index(
                field_name="vector",
                index_params={"index_type": "IVF_FLAT", "metric_type": "COSINE",
                              "params": {"nlist": 128}},
            )
            col.load()
        except VectorStoreError:
            raise
        except Exception as exc:
            raise VectorStoreConnectionError(f"Milvus 建集合失败: {exc}") from exc

    def drop_collection(self, name: str) -> None:
        utility = self._milvus["utility"]
        try:
            if utility.has_collection(name, using=self.alias):
                utility.drop_collection(name, using=self.alias)
        except Exception as exc:
            raise VectorStoreConnectionError(f"Milvus 删集合失败: {exc}") from exc

    def list_collections(self) -> List[str]:
        utility = self._milvus["utility"]
        try:
            return list(utility.list_collections(using=self.alias))
        except Exception as exc:
            raise VectorStoreConnectionError(f"Milvus 不可达: {exc}") from exc

    def insert(self, collection: str, items: List[VectorItem]) -> int:
        if not items:
            return 0
        col = self._get_collection(collection)
        for item in items:
            if len(item.vector) != self.dim:
                raise VectorStoreError(
                    f"向量维度 {len(item.vector)} 与集合维度 {self.dim} 不一致")
        ids = [str(item.id) if item.id else f"auto-{i}" for i, item in enumerate(items)]
        data = [
            ids,
            [item.vector for item in items],
            [item.content[:65535] for item in items],
            [item.metadata or {} for item in items],
        ]
        try:
            col.insert(data)
            col.flush()
            return len(items)
        except Exception as exc:
            raise VectorStoreError(f"Milvus 写入失败: {exc}") from exc

    def delete(self, collection: str, ids: Optional[List[str]] = None,
               filter: Optional[Dict] = None) -> int:
        if not ids and not filter:
            raise VectorStoreError("delete 需要 ids 或 filter 至少一个")
        col = self._get_collection(collection)
        exprs = []
        if ids:
            id_list = ", ".join(json.dumps(str(i)) for i in ids)
            exprs.append(f"id in [{id_list}]")
        meta_expr = self._filter_expr(filter)
        if meta_expr:
            exprs.append(meta_expr)
        expr = " and ".join(exprs)
        try:
            result = col.delete(expr)
            return int(result.delete_count)
        except Exception as exc:
            raise VectorStoreError(f"Milvus 删除失败: {exc}") from exc

    def search(self, collection: str, query_vector: List[float], top_k: int = 5,
               filter: Optional[Dict] = None,
               score_threshold: Optional[float] = None) -> List[SearchHit]:
        if len(query_vector) != self.dim:
            raise VectorStoreError(
                f"查询向量维度 {len(query_vector)} 与集合维度 {self.dim} 不一致")
        col = self._get_collection(collection)
        expr = self._filter_expr(filter) or None
        try:
            results = col.search(
                data=[query_vector], anns_field="vector",
                param={"metric_type": "COSINE", "params": {"nprobe": 16}},
                limit=top_k, expr=expr,
                output_fields=["content", "metadata"],
            )
        except Exception as exc:
            raise VectorStoreError(f"Milvus 检索失败: {exc}") from exc
        hits: List[SearchHit] = []
        for hit in results[0]:
            # COSINE 度量下 distance 即相似度（越大越相似）
            score = float(hit.distance)
            if score_threshold is not None and score < score_threshold:
                continue
            entity = hit.entity
            hits.append(SearchHit(
                id=str(hit.id), score=score,
                content=entity.get("content") or "",
                metadata=entity.get("metadata") or {},
            ))
        return hits

    def keyword_search(self, collection: str, query: str, top_k: int = 5,
                       filter: Optional[Dict] = None) -> List[SearchHit]:
        col = self._get_collection(collection)
        exprs = [f'content like "%{_escape_like(query)}%"']
        meta_expr = self._filter_expr(filter)
        if meta_expr:
            exprs.append(meta_expr)
        try:
            rows = col.query(
                expr=" and ".join(exprs),
                output_fields=["content", "metadata"], limit=top_k,
            )
        except Exception as exc:
            raise VectorStoreError(f"Milvus 关键词检索失败: {exc}") from exc
        # Milvus 2.4 无 BM25 打分，关键词命中给中性分 0，由 RRF 融合排序
        return [
            SearchHit(id=str(r.get("id", "")), score=0.0,
                      content=r.get("content") or "",
                      metadata=r.get("metadata") or {})
            for r in rows
        ]

    def count(self, collection: str, filter: Optional[Dict] = None) -> int:
        col = self._get_collection(collection)
        expr = self._filter_expr(filter) or ""
        try:
            rows = col.query(expr=expr, output_fields=["count(*)"])
            return int(rows[0].get("count(*)", 0)) if rows else 0
        except Exception as exc:
            raise VectorStoreError(f"Milvus 统计失败: {exc}") from exc

    def close(self) -> None:
        try:
            self._milvus["connections"].disconnect(alias=self.alias)
        except Exception:
            logger.warning("Milvus 断开连接失败", exc_info=True)
