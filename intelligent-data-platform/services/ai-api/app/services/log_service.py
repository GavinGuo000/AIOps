"""执行日志服务：分页查询（非 admin 仅本人）+ 详情（归属校验）。"""
from __future__ import annotations

from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.response import BizError, CODE_FORBIDDEN, CODE_NOT_FOUND
from app.models.ai import AiExecutionLog, to_dict
from app.services.common import paginate


def list_logs(db: Session, page: int, size: int, user, scene: str = "",
              status: str = "", trace_id: str = "", agent_code: str = "") -> tuple:
    stmt = select(AiExecutionLog)
    if not user.is_admin:
        stmt = stmt.where(AiExecutionLog.user_id == user.user_id)
    if scene:
        stmt = stmt.where(AiExecutionLog.scene == scene)
    if status:
        stmt = stmt.where(AiExecutionLog.status == status.upper())
    if trace_id:
        stmt = stmt.where(AiExecutionLog.trace_id == trace_id)
    if agent_code:
        stmt = stmt.where(AiExecutionLog.agent_code == agent_code)
    stmt = stmt.order_by(AiExecutionLog.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


def get_log(db: Session, log_id: int, user) -> dict:
    row = db.get(AiExecutionLog, log_id)
    if row is None:
        raise BizError(CODE_NOT_FOUND, f"执行日志不存在: {log_id}")
    if not user.is_admin and row.user_id != user.user_id:
        raise BizError(CODE_FORBIDDEN, "无权访问该执行日志")
    return to_dict(row)