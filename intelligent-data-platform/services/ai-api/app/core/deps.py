"""FastAPI 公共依赖：认证用户 / 数据库会话 / 分页参数。"""
from __future__ import annotations

from typing import Iterator

from fastapi import Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_engine
from app.core.logging import user_id_var
from app.core.security import CurrentUser, authenticate


def get_current_user(request: Request) -> CurrentUser:
    """认证依赖：校验 JWT 并写入用户上下文（审计/脱敏身份依据）。

    同一请求内多次声明本依赖时 FastAPI 缓存结果，只执行一次。
    """
    user = authenticate(request.headers, get_settings().jwt_secret)
    user_id_var.set(user.user_id)
    return user


def get_db() -> Iterator[Session]:
    """请求级数据库会话（惰性连接；首次执行 SQL 时才真正连库）。

    写操作由服务层显式 commit；这里只负责关闭。
    """
    session = Session(get_engine(), future=True)
    try:
        yield session
    finally:
        session.close()


class PageParams:
    """分页参数（page 从 1 开始，契约统一分页）。"""

    def __init__(self, page: int, size: int):
        self.page = page
        self.size = size

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.size


def pagination(
    page: int = Query(1, ge=1, description="页码（从 1 开始）"),
    size: int = Query(20, ge=1, le=200, description="每页条数"),
) -> PageParams:
    return PageParams(page=page, size=size)


# 常用依赖别名
CurrentUserDep = Depends(get_current_user)
DbDep = Depends(get_db)
PageDep = Depends(pagination)