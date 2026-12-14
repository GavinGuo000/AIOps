"""文档索引器：解析 → 切片 → Embedding → 入库 → 状态机。

入库通过 IndexHooks.persist 回调完成（ai-api 负责写 ai_document_chunk
与向量存储），索引器本身不绑定具体存储实现。

状态机：UPLOADED → PARSING → CHUNKING → EMBEDDING → INDEXED / FAILED
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from typing import Callable, List, Optional, Protocol

from embedding.base import BaseEmbedder

from .chunker import Chunk, SlidingWindowChunker
from .parsers import ParseError, ParserRegistry

logger = logging.getLogger(__name__)

# 索引状态常量
STATUS_UPLOADED = "UPLOADED"
STATUS_PARSING = "PARSING"
STATUS_CHUNKING = "CHUNKING"
STATUS_EMBEDDING = "EMBEDDING"
STATUS_INDEXED = "INDEXED"
STATUS_FAILED = "FAILED"


@dataclass
class ChunkRecord:
    """待入库切片记录（含向量）。"""

    chunk_index: int
    content: str
    token_count: int
    metadata: dict
    vector: List[float]


class IndexHooks(Protocol):
    """索引回调协议（由服务层实现）。"""

    def on_status(self, doc_id: int, status: str,
                  error_msg: str = "", chunk_count: int = 0) -> None:
        """状态机推进（写 ai_document.status）。"""

    def persist(self, collection: str, doc_id: int,
                records: List[ChunkRecord]) -> int:
        """切片+向量入库，返回写入条数。"""


@dataclass
class IndexResult:
    """索引结果。"""

    doc_id: int
    status: str
    chunk_count: int = 0
    error_msg: str = ""
    timings: dict = field(default_factory=dict)


class DocumentIndexer:
    """文档索引流水线。"""

    def __init__(self, embedder: BaseEmbedder, hooks: IndexHooks,
                 parser_registry: Optional[ParserRegistry] = None):
        self.embedder = embedder
        self.hooks = hooks
        self.parsers = parser_registry or ParserRegistry()

    def index_document(self, doc_id: int, kb_id: int, file_path: str,
                       file_type: str, collection: str,
                       chunk_size: int = 500, chunk_overlap: int = 50,
                       extra_metadata: Optional[dict] = None) -> IndexResult:
        """执行完整索引流水线；失败置 FAILED 并返回错误（不抛异常中断后台任务）。"""
        timings: dict = {}
        try:
            # 1. 解析
            self.hooks.on_status(doc_id, STATUS_PARSING)
            start = time.perf_counter()
            parsed = self.parsers.parse_file(file_path, file_type)
            timings["parse_ms"] = int((time.perf_counter() - start) * 1000)

            # 2. 切片
            self.hooks.on_status(doc_id, STATUS_CHUNKING)
            start = time.perf_counter()
            chunker = SlidingWindowChunker(chunk_size=chunk_size, overlap=chunk_overlap)
            meta = dict(extra_metadata or {})
            meta.update(parsed.metadata)
            chunks: List[Chunk] = chunker.split(parsed.text, metadata=meta)
            timings["chunk_ms"] = int((time.perf_counter() - start) * 1000)
            if not chunks:
                raise ParseError("文档切片结果为空")

            # 3. Embedding（批量，含维度校验）
            self.hooks.on_status(doc_id, STATUS_EMBEDDING)
            start = time.perf_counter()
            vectors = self.embedder.embed_batch([c.content for c in chunks])
            timings["embedding_ms"] = int((time.perf_counter() - start) * 1000)

            # 4. 入库（DB 切片行 + 向量存储）
            start = time.perf_counter()
            records = [
                ChunkRecord(
                    chunk_index=c.index, content=c.content,
                    token_count=c.token_count,
                    metadata={**c.metadata, "document_id": doc_id, "kb_id": kb_id,
                              "chunk_index": c.index, "token_count": c.token_count,
                              "embedding_model": self.embedder.model,
                              "embedding_version": self.embedder.version},
                    vector=v,
                )
                for c, v in zip(chunks, vectors)
            ]
            written = self.hooks.persist(collection, doc_id, records)
            timings["persist_ms"] = int((time.perf_counter() - start) * 1000)

            # 5. 完成
            self.hooks.on_status(doc_id, STATUS_INDEXED, chunk_count=written)
            return IndexResult(doc_id=doc_id, status=STATUS_INDEXED,
                               chunk_count=written, timings=timings)
        except Exception as exc:
            logger.exception("文档索引失败: doc_id=%s", doc_id)
            error_msg = f"{type(exc).__name__}: {exc}"
            try:
                self.hooks.on_status(doc_id, STATUS_FAILED, error_msg=error_msg)
            except Exception:
                logger.exception("更新失败状态也失败: doc_id=%s", doc_id)
            return IndexResult(doc_id=doc_id, status=STATUS_FAILED,
                               error_msg=error_msg, timings=timings)
