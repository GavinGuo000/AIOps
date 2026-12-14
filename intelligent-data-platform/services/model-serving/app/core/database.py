"""数据库会话管理（SQLAlchemy 2.0，PostgreSQL；测试可注入 sqlite 引擎）。"""

from __future__ import annotations

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings


class Base(DeclarativeBase):
    """ORM  declarative 基类。"""


_engine = None
_session_factory = None


def get_engine():
    """懒加载引擎（DATABASE_URL 可整体覆盖）。"""
    global _engine
    if _engine is None:
        url = settings.database_url()
        kwargs: dict = {"pool_pre_ping": True}
        if url.startswith("sqlite"):
            kwargs["connect_args"] = {"check_same_thread": False}
        _engine = create_engine(url, **kwargs)
    return _engine


def override_engine(engine) -> None:
    """替换引擎（测试注入 sqlite；传 None 重置为懒加载）。"""
    global _engine, _session_factory
    _engine = engine
    _session_factory = None


def get_session_factory():
    """懒加载会话工厂（expire_on_commit=False，提交后对象仍可读取）。"""
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(bind=get_engine(), expire_on_commit=False, autoflush=False)
    return _session_factory


def get_db():
    """FastAPI 依赖：每请求一个会话，结束自动关闭。"""
    db = get_session_factory()()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """按 ORM 元数据建表（checkfirst；生产以 sql/postgres/03_ml.sql 为准）。"""
    from ..models import ml  # noqa: F401  确保全部表已注册

    Base.metadata.create_all(get_engine())