"""数据库访问：lazy engine + 会话作用域 + 可用性探测。

契约：外部服务（含 PostgreSQL）不可达时返回 50300，服务不崩溃。
- 启动不连库：engine 首次使用时创建（create_engine 本身不建立连接）；
- connect_timeout 短超时，保证不可达时快速失败；
- pool_pre_ping 剔除失效连接；
- SQLAlchemyError 由全局异常处理器映射为 50300/40000/50000。
"""
from __future__ import annotations

import logging
from contextlib import contextmanager

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_engine = None


def get_engine():
    """获取 SQLAlchemy Engine（惰性创建，进程内单例）。"""
    global _engine
    if _engine is None:
        from sqlalchemy import create_engine

        settings = get_settings()
        _engine = create_engine(
            settings.database_url,
            pool_pre_ping=True,
            pool_size=settings.db_pool_size,
            max_overflow=settings.db_max_overflow,
            pool_recycle=1800,
            connect_args={"connect_timeout": settings.db_connect_timeout},
            future=True,
        )
    return _engine


def reset_engine() -> None:
    """释放并重置 engine（测试/配置切换用）。"""
    global _engine
    if _engine is not None:
        try:
            _engine.dispose()
        except Exception:
            logger.exception("释放数据库连接池失败")
    _engine = None


@contextmanager
def session_scope():
    """独立会话作用域（后台任务/执行日志 sink 使用）：自动提交/回滚/关闭。"""
    from sqlalchemy.orm import Session

    session = Session(get_engine(), future=True)
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def db_available() -> bool:
    """探测数据库连通性（/health 使用；不可达返回 False，不抛异常）。"""
    from sqlalchemy import text
    from sqlalchemy.exc import SQLAlchemyError

    try:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except SQLAlchemyError:
        return False
    except Exception:
        logger.exception("数据库探测异常")
        return False