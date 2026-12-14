"""文档路由：上传（后台索引）/ 列表 / 详情 / 切片 / 重建 / 删除 / 状态。"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Query, UploadFile
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.services import knowledge_service

router = APIRouter(prefix="/documents", tags=["文档"],
                   dependencies=[Depends(get_current_user)])


@router.post("/upload", summary="上传文档（自动触发后台索引）")
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(..., description="pdf/docx/txt/md/markdown"),
    kb_id: int = Form(..., description="知识库 id"),
    chunk_size: Optional[int] = Form(None, ge=50, le=4000, description="覆盖知识库默认切片大小"),
    chunk_overlap: Optional[int] = Form(None, ge=0, le=1000, description="覆盖知识库默认重叠"),
    db: Session = DbDep,
    user: CurrentUser = CurrentUserDep,
):
    content = await file.read()
    doc = knowledge_service.upload_document(
        db, kb_id, file.filename or "", content, chunk_size, chunk_overlap, user.user_id)
    background_tasks.add_task(knowledge_service.run_index, doc["id"])
    return R.ok(doc)


@router.get("", summary="文档分页列表")
def list_documents(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep,
                   kb_id: Optional[int] = Query(None, description="按知识库过滤"),
                   status: str = Query("", description="按索引状态过滤")):
    records, total = knowledge_service.list_documents(db, page.page, page.size, kb_id, status)
    return R.page(records, total, page.page, page.size)


@router.get("/{doc_id}", summary="文档详情")
def get_document(doc_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(knowledge_service.get_document(db, doc_id))


@router.get("/{doc_id}/chunks", summary="文档切片分页（不含向量）")
def list_chunks(doc_id: int, page: PageDep, db: Session = DbDep,
                user: CurrentUser = CurrentUserDep):
    records, total = knowledge_service.list_chunks(db, doc_id, page.page, page.size)
    return R.page(records, total, page.page, page.size)


@router.post("/{doc_id}/reindex", summary="重建索引（后台执行）")
def reindex_document(doc_id: int, background_tasks: BackgroundTasks,
                     db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    doc = knowledge_service.reindex_document(db, doc_id, user.user_id)
    background_tasks.add_task(knowledge_service.run_index, doc_id, True)
    return R.ok(doc)


@router.delete("/{doc_id}", summary="删除文档（级联逻辑删除切片/向量）")
def delete_document(doc_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    knowledge_service.delete_document(db, doc_id, user.user_id)
    return R.ok()


@router.get("/{doc_id}/status", summary="索引状态查询")
def document_status(doc_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(knowledge_service.document_status(db, doc_id))