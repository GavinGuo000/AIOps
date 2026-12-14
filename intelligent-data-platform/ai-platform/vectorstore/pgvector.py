"""pgvector 向量存储实现（开发默认）。

复用 ai_document_chunk 表（契约规定 ai 域仅 11 张表，不另建向量表）：
- collection = 知识库 id（kb_id 逻辑分区）；
- 向量列 embedding vector(dim)，余弦距离 <=>，相似度 = 1 - 距离；
- 关键词检索：PG 全文（simple 配置）+ ILIKE 回退（中文未装 zhparser 时可用）；
- 删除为逻辑删除（deleted=1），与公共字段契约一致。
"""
from __future__ import annotations

import logging
from typing import Dict, List, Optional

from sqlalchemy import (
    BigInteger, Column, MetaData, SmallInteger, Table, Text, and_, func, select,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from .base import (
    BaseVectorStore, SearchHit, VectorItem, VectorStoreConnectionError,
    VectorStoreError,
)

logger = logging.getLogger(__name__)

try:
    from pgvector.sqlalchemy import Vector
except ImportError as exc:  # pragma: no cover - 依赖缺失时给出明确错误
    raise ImportError("pgvector 实现需要安装 pgvector==0.2.5") from exc


class PgVectorStore(BaseVectorStore):
    """基于 SQLAlchemy + pgvector 的向量存储。"""

    provider = "pgvector"

    def __init__(self, engine, dim: int = 768, table_name: str = "ai_document_chunk"):
        self.engine = engine
        self.dim = dim
        self._collections: set = set()
        # 按 ai_document_chunk 契约结构定义表映射（不反射，避免初始化即连库）
        self._table = Table(
            table_name, MetaData(),
            Column("id", BigInteger, primary_key=True),
            Column("kb_id", BigInteger, nullable=False),
            Column("document_id", BigInteger, nullable=False),
            Column("chunk_index", SmallInteger),
            Column("content", Text, nullable=False),
            Column("token_count", BigInteger),
            Column("metadata", JSONB),
            Column("embedding", Vector(dim)),
            Column("deleted", SmallInteger, nullable=False, default=0),
        )

    # ---- 内部工具 ----
    def _kb_id(self, name: str) -> int:
        try:
            return int(name)
        except (TypeError, ValueError) as exc:
            raise VectorStoreError(
                f"pgvector collection 必须为知识库 id（数字字符串），收到: {name!r}") from exc

    def _conditions(self, name: str, filter: Optional[Dict]):
        t = self._table
        conds = [t.c.kb_id == self._kb_id(name), t.c.deleted == 0]
        for key, value in (filter or {}).items():
            if key == "document_id":
                conds.append(t.c.document_id == int(value))
            elif key == "kb_id":
                conds.append(t.c.kb_id == int(value))
            elif key == "chunk_index":
                conds.append(t.c.chunk_index == int(value))
            else:
                # 其余键走 metadata JSONB 包含匹配（@>）
                conds.append(t.c.metadata.contains({key: value}))
        return conds

    # ---- 接口实现 ----
    def create_collection(self, name: str, dim: int,
                          metadata: Optional[dict] = None) -> None:
        if dim != self.dim:
            raise VectorStoreError(
                f"集合维度 {dim} 与向量列维度 {self.dim} 不一致；"
                "更换维度需重建 ai_document_chunk.embedding 列与 HNSW 索引")
        self._kb_id(name)  # 校验合法性
        self._collections.add(str(name))

    def drop_collection(self, name: str) -> None:
        t = self._table
        try:
            with self.engine.begin() as conn:
                conn.execute(
                    t.update().where(t.c.kb_id == self._kb_id(name), t.c.deleted == 0)
                    .values(deleted=1))
        except OperationalError as exc:
            raise VectorStoreConnectionError(f"PostgreSQL 不可达: {exc}") from exc
        self._collections.discard(str(name))

    def list_collections(self) -> List[str]:
        t = self._table
        try:
            with self.engine.connect() as conn:
                rows = conn.execute(
                    select(t.c.kb_id).where(t.c.deleted == 0).distinct()).fetchall()
            names = {str(r[0]) for r in rows} | self._collections
            return sorted(names)
        except OperationalError as exc:
            raise VectorStoreConnectionError(f"PostgreSQL 不可达: {exc}") from exc

    def insert(self, collection: str, items: List[VectorItem]) -> int:
        if not items:
            return 0
        kb_id = self._kb_id(collection)
        rows = []
        for item in items:
            if len(item.vector) != self.dim:
                raise VectorStoreError(
                    f"向量维度 {len(item.vector)} 与列维度 {self.dim} 不一致")
            meta = dict(item.metadata or {})
            row = {
                "kb_id": kb_id,
                "document_id": int(meta.get("document_id", 0)),
                "chunk_index": int(meta.get("chunk_index", 0)),
                "content": item.content,
                "token_count": int(meta.get("token_count", 0)),
                "metadata": meta,
                "embedding": item.vector,
                "deleted": 0,
            }
            if item.id:
                row["id"] = int(item.id)
            rows.append(row)
        try:
            with self.engine.begin() as conn:
                conn.execute(self._table.insert(), rows)
        except OperationalError as exc:
            raise VectorStoreConnectionError(f"PostgreSQL 不可达: {exc}") from exc
        except SQLAlchemyError as exc:
            raise VectorStoreError(f"向量写入失败: {exc}") from exc
        self._collections.add(str(collection))
        return len(rows)

    def delete(self, collection: str, ids: Optional[List[str]] = None,
               filter: Optional[Dict] = None) -> int:
        if not ids and not filter:
            raise VectorStoreError("delete 需要 ids 或 filter 至少一个")
        t = self._table
        conds = self._conditions(collection, filter)
        if ids:
            conds.append(t.c.id.in_([int(i) for i in ids]))
        try:
            with self.engine.begin() as conn:
                result = conn.execute(
                    t.update().where(and_(*conds)).values(deleted=1))
                return int(result.rowcount or 0)
        except OperationalError as exc:
            raise VectorStoreConnectionError(f"PostgreSQL 不可达: {exc}") from exc

    def search(self, collection: str, query_vector: List[float], top_k: int = 5,
               filter: Optional[Dict] = None,
               score_threshold: Optional[float] = None) -> List[SearchHit]:
        if len(query_vector) != self.dim:
            raise VectorStoreError(
                f"查询向量维度 {len(query_vector)} 与列维度 {self.dim} 不一致")
        t = self._table
        distance = t.c.embedding.cosine_distance(query_vector)
        stmt = (
            select(t.c.id, t.c.content, t.c.metadata,
                   (1 - distance).label("score"))
            .where(and_(*self._conditions(collection, filter)))
            .order_by(distance)
            .limit(top_k)
        )
        try:
            with self.engine.connect() as conn:
                rows = conn.execute(stmt).fetchall()
        except OperationalError as exc:
            raise VectorStoreConnectionError(f"PostgreSQL 不可达: {exc}") from exc
        hits = []
        for row in rows:
            score = float(row.score) if row.score is not None else 0.0
            if score_threshold is not None and score < score_threshold:
                continue
            hits.append(SearchHit(
                id=str(row.id), score=score, content=row.content,
                metadata=row.metadata or {},
            ))
        return hits

    def keyword_search(self, collection: str, query: str, top_k: int = 5,
                       filter: Optional[Dict] = None) -> List[SearchHit]:
        t = self._table
        ts_vector = func.to_tsvector("simple", t.c.content)
        ts_query = func.plainto_tsquery("simple", query)
        rank = func.ts_rank(ts_vector, ts_query)
        # 中文未安装 zhparser 时 simple 分词效果有限，用 ILIKE 回退保证召回
        match_cond = (ts_vector.op("@@")(ts_query)) | (t.c.content.ilike(f"%{query}%"))
        stmt = (
            select(t.c.id, t.c.content, t.c.metadata, rank.label("score"))
            .where(and_(*self._conditions(collection, filter), match_cond))
            .order_by(rank.desc())
            .limit(top_k)
        )
        try:
            with self.engine.connect() as conn:
                rows = conn.execute(stmt).fetchall()
        except OperationalError as exc:
            raise VectorStoreConnectionError(f"PostgreSQL 不可达: {exc}") from exc
        return [
            SearchHit(id=str(r.id), score=float(r.score or 0.0),
                      content=r.content, metadata=r.metadata or {})
            for r in rows
        ]

    def count(self, collection: str, filter: Optional[Dict] = None) -> int:
        t = self._table
        stmt = select(func.count()).select_from(t).where(
            and_(*self._conditions(collection, filter)))
        try:
            with self.engine.connect() as conn:
                return int(conn.execute(stmt).scalar() or 0)
        except OperationalError as exc:
            raise VectorStoreConnectionError(f"PostgreSQL 不可达: {exc}") from exc
