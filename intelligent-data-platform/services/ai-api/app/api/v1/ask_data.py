"""智能问数路由：问数 / Doris 元数据 / 执行历史。"""
from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.ask_data import AskDataRequestSchema
from app.services import ask_data_service

router = APIRouter(prefix="/ask-data", tags=["智能问数"],
                   dependencies=[Depends(get_current_user)])


@router.post("", summary="智能问数（NL2SQL+执行+脱敏+分析+ECharts）")
def ask_data(req: AskDataRequestSchema, db: Session = DbDep,
             user: CurrentUser = CurrentUserDep):
    return R.ok(ask_data_service.ask(db, req, user))


@router.get("/metadata", summary="Doris 表结构元数据")
def metadata(db: Session = DbDep, user: CurrentUser = CurrentUserDep,
             database: str = Query("ads", description="数据库名"),
             tables: Optional[List[str]] = Query(None, description="限定表（可多选）")):
    return R.ok(ask_data_service.metadata(db, database, tables))


@router.get("/history", summary="问数执行历史（非 admin 仅本人）")
def history(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    records, total = ask_data_service.history(db, page.page, page.size, user)
    return R.page(records, total, page.page, page.size)