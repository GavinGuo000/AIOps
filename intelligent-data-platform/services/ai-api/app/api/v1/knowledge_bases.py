"""知识库路由：CRUD（id 即向量 collection 标识）。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.knowledge import KnowledgeBaseCreate, KnowledgeBaseUpdate
from app.services import knowledge_service

router = APIRouter(prefix="/knowledge-bases", tags=["知识库"],
                   dependencies=[Depends(get_current_user)])


@router.get("", summary="知识库分页列表")
def list_kbs(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep,
             keyword: str = Query("", description="名称/编码模糊搜索")):
    records, total = knowledge_service.list_kbs(db, page.page, page.size, keyword)
    return R.page(records, total, page.page, page.size)


@router.post("", summary="创建知识库")
def create_kb(data: KnowledgeBaseCreate, db: Session = DbDep,
              user: CurrentUser = CurrentUserDep):
    return R.ok(knowledge_service.create_kb(db, data, user.user_id))


@router.get("/{kb_id}", summary="知识库详情")
def get_kb(kb_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(knowledge_service.get_kb(db, kb_id))


@router.put("/{kb_id}", summary="更新知识库")
def update_kb(kb_id: int, data: KnowledgeBaseUpdate, db: Session = DbDep,
              user: CurrentUser = CurrentUserDep):
    return R.ok(knowledge_service.update_kb(db, kb_id, data, user.user_id))


@router.delete("/{kb_id}", summary="删除知识库（级联逻辑删除文档/切片）")
def delete_kb(kb_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    knowledge_service.delete_kb(db, kb_id, user.user_id)
    return R.ok()