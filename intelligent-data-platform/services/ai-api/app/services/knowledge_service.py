"""知识库与文档服务：KB CRUD / 上传去重 / 后台索引 / 重建 / 切片查询。

索引状态机：UPLOADED → PARSING → CHUNKING → EMBEDDING → INDEXED / FAILED。
- 上传：扩展名白名单 + sha256 按知识库去重 + 本地 UPLOAD_DIR 存储；
- 索引：BackgroundTasks 调用 run_index（自开会话，不阻塞请求）；
- persist 回调：pgvector 直接写 ai_document_chunk（向量即表内列）；
  milvus 先写 ORM 行取主键作为向量 id，再写远端集合；
- 删除：向量存储 + ORM 切片 + 文档级联逻辑删除。
"""
from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import session_scope
from app.core.response import BizError, CODE_BAD_REQUEST, CODE_NOT_FOUND
from app.models.ai import AiDocument, AiDocumentChunk, AiKnowledgeBase, to_dict
from app.schemas.knowledge import KnowledgeBaseCreate, KnowledgeBaseUpdate
from app.services import assembly
from app.services.common import apply_update, check_unique, get_or_404, paginate, soft_delete

logger = logging.getLogger(__name__)

# 上传扩展名白名单（与 knowledge-base 解析器一致）
ALLOWED_EXTENSIONS = {"pdf", "docx", "txt", "md", "markdown"}


# ------------------------------------------------------------
# 知识库 CRUD
# ------------------------------------------------------------
def list_kbs(db: Session, page: int, size: int, keyword: str = "") -> tuple:
    stmt = select(AiKnowledgeBase).where(AiKnowledgeBase.deleted == 0)
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(AiKnowledgeBase.name.ilike(like) | AiKnowledgeBase.code.ilike(like))
    stmt = stmt.order_by(AiKnowledgeBase.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


def get_kb(db: Session, kb_id: int) -> dict:
    return to_dict(get_or_404(db, AiKnowledgeBase, kb_id, "知识库"))


def create_kb(db: Session, data: KnowledgeBaseCreate, user_id: str) -> dict:
    """创建知识库：flush 取 id → 创建向量 collection（id 即集合标识）→ commit。"""
    check_unique(db, AiKnowledgeBase, "code", data.code, label="知识库编码")
    if data.chunk_overlap >= data.chunk_size:
        raise BizError(CODE_BAD_REQUEST, "chunk_overlap 必须小于 chunk_size")
    if data.embedding_config_id is not None:
        assembly.load_embedding_config(db, data.embedding_config_id)
    row = AiKnowledgeBase(**data.model_dump())
    row.create_by = user_id
    row.update_by = user_id
    db.add(row)
    db.flush()
    assembly.get_vectorstore().create_collection(str(row.id), get_settings().embedding_dim)
    db.commit()
    db.refresh(row)
    return to_dict(row)


def update_kb(db: Session, kb_id: int, data: KnowledgeBaseUpdate, user_id: str) -> dict:
    row = get_or_404(db, AiKnowledgeBase, kb_id, "知识库")
    if data.embedding_config_id is not None:
        assembly.load_embedding_config(db, data.embedding_config_id)
    apply_update(row, data.model_dump(), user_id)
    if row.chunk_overlap >= row.chunk_size:
        raise BizError(CODE_BAD_REQUEST, "chunk_overlap 必须小于 chunk_size")
    db.commit()
    db.refresh(row)
    return to_dict(row)


def delete_kb(db: Session, kb_id: int, user_id: str) -> None:
    """删除知识库：级联逻辑删除文档/切片 + 删除向量 collection。"""
    kb = get_or_404(db, AiKnowledgeBase, kb_id, "知识库")
    now = datetime.now(timezone.utc)
    assembly.get_vectorstore().drop_collection(str(kb.id))
    db.execute(update(AiDocumentChunk).where(
        AiDocumentChunk.kb_id == kb.id, AiDocumentChunk.deleted == 0
    ).values(deleted=1, update_by=user_id, update_time=now))
    db.execute(update(AiDocument).where(
        AiDocument.kb_id == kb.id, AiDocument.deleted == 0
    ).values(deleted=1, update_by=user_id, update_time=now))
    soft_delete(kb, user_id)
    db.commit()


# ------------------------------------------------------------
# 文档上传 / 索引
# ------------------------------------------------------------
def upload_document(db: Session, kb_id: int, filename: str, content: bytes,
                    chunk_size: Optional[int], chunk_overlap: Optional[int],
                    user_id: str) -> dict:
    """上传文档：校验 → 去重 → 落盘 → 登记（索引由后台任务执行）。"""
    kb = get_or_404(db, AiKnowledgeBase, kb_id, "知识库")
    if kb.status != "active":
        raise BizError(CODE_BAD_REQUEST, "知识库已停用，禁止上传")
    ext = Path(filename or "").suffix.lower().lstrip(".")
    if ext not in ALLOWED_EXTENSIONS:
        raise BizError(CODE_BAD_REQUEST,
                       f"不支持的文件类型: {ext or '未知'}，支持: pdf/docx/txt/md/markdown")
    settings = get_settings()
    if not content:
        raise BizError(CODE_BAD_REQUEST, "文件内容为空")
    if len(content) > settings.max_upload_mb * 1024 * 1024:
        raise BizError(CODE_BAD_REQUEST, f"文件超过 {settings.max_upload_mb}MB 上限")
    digest = hashlib.sha256(content).hexdigest()
    duplicate = db.execute(select(AiDocument.id).where(
        AiDocument.kb_id == kb.id, AiDocument.content_hash == digest,
        AiDocument.deleted == 0)).first()
    if duplicate is not None:
        raise BizError(CODE_BAD_REQUEST, "文档内容与已有文档重复（sha256 一致）")
    # 显式传入的切片参数覆盖知识库默认值（ai_document 无切片参数列）
    if chunk_size is not None:
        kb.chunk_size = chunk_size
    if chunk_overlap is not None:
        kb.chunk_overlap = chunk_overlap
    if kb.chunk_overlap >= kb.chunk_size:
        raise BizError(CODE_BAD_REQUEST, "chunk_overlap 必须小于 chunk_size")
    directory = Path(settings.upload_dir) / f"kb_{kb.id}"
    directory.mkdir(parents=True, exist_ok=True)
    stored = directory / f"{uuid.uuid4().hex}.{ext}"
    stored.write_bytes(content)
    doc = AiDocument(
        kb_id=kb.id, name=(filename or stored.name)[:256], file_type=ext,
        file_path=str(stored), file_size=len(content), content_hash=digest,
        status="UPLOADED", create_by=user_id, update_by=user_id)
    db.add(doc)
    kb.doc_count += 1
    kb.update_by = user_id
    kb.update_time = datetime.now(timezone.utc)
    db.commit()
    db.refresh(doc)
    return to_dict(doc)


class _IndexHooks:
    """索引回调：状态机写 ai_document；切片+向量按存储供应商入库。"""

    def __init__(self, vectorstore, collection: str):
        self.vectorstore = vectorstore
        self.collection = collection

    def on_status(self, doc_id: int, status: str, error_msg: str = "",
                  chunk_count: int = 0) -> None:
        with session_scope() as db:
            doc = db.get(AiDocument, doc_id)
            if doc is None or doc.deleted == 1:
                return
            doc.status = status
            doc.error_msg = (error_msg or "")[:2000]
            if chunk_count:
                doc.chunk_count = chunk_count
            doc.update_time = datetime.now(timezone.utc)

    def persist(self, collection: str, doc_id: int, records: list) -> int:
        from vectorstore.base import VectorItem

        if get_settings().vector_store == "pgvector":
            # pgvector 实现直接写 ai_document_chunk（读 metadata 实体列）
            items = [VectorItem(id=None, vector=r.vector, content=r.content,
                                metadata=r.metadata) for r in records]
            return self.vectorstore.insert(collection, items)
        # milvus 等远端存储：先写 ORM 行取主键作为向量 id（便于按 id 删除）
        with session_scope() as db:
            rows = [AiDocumentChunk(
                kb_id=int(collection), document_id=doc_id, chunk_index=r.chunk_index,
                content=r.content, token_count=r.token_count,
                chunk_metadata=r.metadata, embedding=r.vector) for r in records]
            db.add_all(rows)
            db.flush()
            items = [VectorItem(id=str(row.id), vector=r.vector, content=r.content,
                                metadata=r.metadata) for row, r in zip(rows, records)]
        return self.vectorstore.insert(collection, items)


def run_index(doc_id: int, reindex: bool = False) -> None:
    """后台索引任务：自开会话读取元数据，索引过程不持有长事务。

    任何异常只记录日志并置 FAILED，不向后台任务调度器抛出。
    """
    try:
        with session_scope() as db:
            doc = db.get(AiDocument, doc_id)
            if doc is None or doc.deleted == 1:
                logger.warning("索引任务跳过：文档不存在或已删除 doc_id=%s", doc_id)
                return
            kb = db.get(AiKnowledgeBase, doc.kb_id)
            if kb is None or kb.deleted == 1:
                raise BizError(CODE_NOT_FOUND, f"知识库不存在: {doc.kb_id}")
            embedder = assembly.get_embedder(db, kb.embedding_config_id)
            vectorstore = assembly.get_vectorstore()
            collection = str(kb.id)
            file_path, file_type = doc.file_path, doc.file_type
            kb_id, doc_name = kb.id, doc.name
            chunk_size, chunk_overlap = kb.chunk_size, kb.chunk_overlap
            if reindex:
                # 重建：先清理旧向量与切片（逻辑删除）
                vectorstore.delete(collection, filter={"document_id": doc_id})
                db.execute(update(AiDocumentChunk).where(
                    AiDocumentChunk.document_id == doc_id, AiDocumentChunk.deleted == 0
                ).values(deleted=1, update_time=datetime.now(timezone.utc)))

        from compat import load_hyphen_package

        knowledge_base = load_hyphen_package("knowledge-base", "knowledge_base")
        indexer = knowledge_base.DocumentIndexer(embedder, _IndexHooks(vectorstore, collection))
        result = indexer.index_document(
            doc_id=doc_id, kb_id=kb_id, file_path=file_path, file_type=file_type,
            collection=collection, chunk_size=chunk_size, chunk_overlap=chunk_overlap,
            extra_metadata={"file_name": doc_name, "document_name": doc_name})
        assembly.record_execution(
            scene="embedding", input_text=doc_name,
            output_text=f"status={result.status} chunk_count={result.chunk_count}",
            latency_ms=sum(result.timings.values()),
            status="SUCCESS" if result.status == "INDEXED" else "FAILED",
            error_msg=result.error_msg,
            extra={"doc_id": doc_id, "kb_id": kb_id, "reindex": reindex,
                   "timings": result.timings})
    except Exception as exc:
        logger.exception("文档索引任务失败: doc_id=%s", doc_id)
        try:
            with session_scope() as db:
                doc = db.get(AiDocument, doc_id)
                if doc is not None and doc.deleted == 0:
                    doc.status = "FAILED"
                    doc.error_msg = f"{type(exc).__name__}: {exc}"[:2000]
                    doc.update_time = datetime.now(timezone.utc)
        except Exception:
            logger.exception("写入索引失败状态也失败: doc_id=%s", doc_id)


def reindex_document(db: Session, doc_id: int, user_id: str) -> dict:
    """重建索引前置校验（实际索引由后台任务 run_index(reindex=True) 执行）。"""
    doc = get_or_404(db, AiDocument, doc_id, "文档")
    get_or_404(db, AiKnowledgeBase, doc.kb_id, "知识库")
    doc.update_by = user_id
    doc.update_time = datetime.now(timezone.utc)
    db.commit()
    db.refresh(doc)
    return to_dict(doc)


def delete_document(db: Session, doc_id: int, user_id: str) -> None:
    """删除文档：向量 + 切片 + 文档逻辑删除，知识库计数 -1。"""
    doc = get_or_404(db, AiDocument, doc_id, "文档")
    assembly.get_vectorstore().delete(str(doc.kb_id), filter={"document_id": doc.id})
    db.execute(update(AiDocumentChunk).where(
        AiDocumentChunk.document_id == doc.id, AiDocumentChunk.deleted == 0
    ).values(deleted=1, update_by=user_id, update_time=datetime.now(timezone.utc)))
    soft_delete(doc, user_id)
    kb = db.get(AiKnowledgeBase, doc.kb_id)
    if kb is not None and kb.deleted == 0:
        kb.doc_count = max(0, kb.doc_count - 1)
        kb.update_by = user_id
        kb.update_time = datetime.now(timezone.utc)
    db.commit()


def list_documents(db: Session, page: int, size: int, kb_id: Optional[int] = None,
                   status: str = "") -> tuple:
    stmt = select(AiDocument).where(AiDocument.deleted == 0)
    if kb_id is not None:
        stmt = stmt.where(AiDocument.kb_id == kb_id)
    if status:
        stmt = stmt.where(AiDocument.status == status.upper())
    stmt = stmt.order_by(AiDocument.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


def get_document(db: Session, doc_id: int) -> dict:
    return to_dict(get_or_404(db, AiDocument, doc_id, "文档"))


def document_status(db: Session, doc_id: int) -> dict:
    doc = get_or_404(db, AiDocument, doc_id, "文档")
    return {"id": doc.id, "status": doc.status, "error_msg": doc.error_msg,
            "chunk_count": doc.chunk_count,
            "update_time": doc.update_time.isoformat() if doc.update_time else None}


def list_chunks(db: Session, doc_id: int, page: int, size: int) -> tuple:
    """切片分页（排除向量列，避免响应体膨胀）。"""
    get_or_404(db, AiDocument, doc_id, "文档")
    stmt = select(AiDocumentChunk).where(
        AiDocumentChunk.document_id == doc_id, AiDocumentChunk.deleted == 0
    ).order_by(AiDocumentChunk.chunk_index.asc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total