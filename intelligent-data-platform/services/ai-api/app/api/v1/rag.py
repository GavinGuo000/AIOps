"""RAG 查询路由。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.rag import RagQueryRequest
from app.services import rag_service

router = APIRouter(prefix="/rag", tags=["RAG"],
                   dependencies=[Depends(get_current_user)])


@router.post("/query", summary="RAG 查询（检索+重排+生成+引用来源）")
def query(req: RagQueryRequest, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(rag_service.query(db, req, user.user_id))