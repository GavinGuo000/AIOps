"""对话路由：会话 CRUD / 消息列表与发送 / 消息反馈。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.chat import FeedbackRequest, SendMessageRequest, SessionCreate, SessionUpdate
from app.services import chat_service

router = APIRouter(prefix="/chat", tags=["对话"],
                   dependencies=[Depends(get_current_user)])


@router.get("/sessions", summary="会话分页列表（仅本人）")
def list_sessions(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    records, total = chat_service.list_sessions(db, page.page, page.size, user)
    return R.page(records, total, page.page, page.size)


@router.post("/sessions", summary="创建会话（可绑定 Agent/知识库/模型）")
def create_session(data: SessionCreate, db: Session = DbDep,
                   user: CurrentUser = CurrentUserDep):
    return R.ok(chat_service.create_session(db, data, user))


@router.get("/sessions/{session_id}", summary="会话详情")
def get_session(session_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(chat_service.get_session(db, session_id, user))


@router.put("/sessions/{session_id}", summary="更新会话标题")
def update_session(session_id: int, data: SessionUpdate, db: Session = DbDep,
                   user: CurrentUser = CurrentUserDep):
    return R.ok(chat_service.update_session(db, session_id, data, user))


@router.delete("/sessions/{session_id}", summary="删除会话（级联逻辑删除消息）")
def delete_session(session_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    chat_service.delete_session(db, session_id, user)
    return R.ok()


@router.get("/sessions/{session_id}/messages", summary="消息分页列表")
def list_messages(session_id: int, page: PageDep, db: Session = DbDep,
                  user: CurrentUser = CurrentUserDep):
    records, total = chat_service.list_messages(db, session_id, page.page, page.size, user)
    return R.page(records, total, page.page, page.size)


@router.post("/sessions/{session_id}/messages", summary="发送消息（生成 assistant 回复）")
def send_message(session_id: int, req: SendMessageRequest, db: Session = DbDep,
                 user: CurrentUser = CurrentUserDep):
    return R.ok(chat_service.send_message(db, session_id, req, user))


@router.post("/messages/{message_id}/feedback", summary="消息反馈（1 赞 / -1 踩）")
def feedback(message_id: int, req: FeedbackRequest, db: Session = DbDep,
             user: CurrentUser = CurrentUserDep):
    return R.ok(chat_service.feedback(db, message_id, req, user))