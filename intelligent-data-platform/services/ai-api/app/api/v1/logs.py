"""执行日志路由：分页查询（非 admin 仅本人）+ 详情。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.services import log_service

router = APIRouter(prefix="/logs", tags=["执行日志"],
                   dependencies=[Depends(get_current_user)])


@router.get("", summary="执行日志分页列表")
def list_logs(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep,
              scene: str = Query("", description="chat/rag/agent/ask_data/embedding/model_test"),
              status: str = Query("", description="SUCCESS/FAILED"),
              trace_id: str = Query("", description="按链路 id 过滤"),
              agent_code: str = Query("", description="按 Agent 编码过滤")):
    records, total = log_service.list_logs(db, page.page, page.size, user,
                                           scene, status, trace_id, agent_code)
    return R.page(records, total, page.page, page.size)


@router.get("/{log_id}", summary="执行日志详情")
def get_log(log_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(log_service.get_log(db, log_id, user))