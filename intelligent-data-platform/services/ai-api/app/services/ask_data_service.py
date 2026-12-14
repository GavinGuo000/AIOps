"""智能问数服务：身份注入 → 流水线执行 → 错误码映射 / 元数据 / 历史。

安全约定：
- user_id/username/roles 一律取认证用户（JWT），不信任请求体声明；
- max_rows/timeout_seconds 用服务端上限截断；
- 表/字段白名单来自环境变量配置；
- 流水线自带审计（scene=ask_data），失败按异常类型映射统一错误码。
"""
from __future__ import annotations

from dataclasses import asdict
from typing import List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import trace_id_var
from app.core.response import (
    BizError, CODE_BAD_REQUEST, CODE_INTERNAL_ERROR, CODE_SERVICE_UNAVAILABLE,
)
from app.models.ai import AiExecutionLog, to_dict
from app.schemas.ask_data import AskDataRequestSchema
from app.services import assembly
from app.services.common import paginate


def _map_failure(error_msg: str) -> int:
    """FAILED 结果按异常类名映射错误码（error_msg 格式：类名: 详情）。"""
    name = error_msg.split(":", 1)[0].strip()
    if name.endswith("ConnectionError") or name.endswith("TimeoutError"):
        return CODE_SERVICE_UNAVAILABLE
    if name == "SQLSecurityError":
        return CODE_BAD_REQUEST
    return CODE_INTERNAL_ERROR


def ask(db: Session, req: AskDataRequestSchema, user) -> dict:
    """执行问数流水线（永不抛业务异常，失败结果在此映射为 BizError）。"""
    from ask_data import AskDataPipeline, AskDataRequest

    settings = get_settings()
    pipeline = AskDataPipeline(
        assembly.get_llm(db, req.model_config_id),
        assembly.get_doris(),
        prompt_manager=assembly.get_prompt_manager(db),
        recorder=assembly.get_recorder())
    request = AskDataRequest(
        question=req.question,
        user_id=user.user_id, username=user.username, roles=list(user.roles),
        database=req.database, tables=req.tables,
        max_rows=min(req.max_rows, settings.ask_data_max_rows),
        timeout_seconds=min(req.timeout_seconds, settings.ask_data_timeout_seconds),
        allowed_tables=settings.ask_data_allowed_tables,
        allowed_columns=settings.ask_data_allowed_columns,
        sensitive_columns=req.sensitive_columns,
        trace_id=trace_id_var.get(""))
    result = pipeline.run(request)
    if result.status == "FAILED":
        raise BizError(_map_failure(result.error_msg), result.error_msg)
    return asdict(result)


def metadata(db: Session, database: str, tables: Optional[List[str]]) -> dict:
    """Doris 表结构元数据（供前端选表/展示）。"""
    doris = assembly.get_doris()
    names = tables if tables else doris.list_tables(database)
    return {
        "database": database,
        "tables": [{"table": name, "columns": doris.table_schema(database, name)}
                   for name in names],
    }


def history(db: Session, page: int, size: int, user) -> tuple:
    """问数执行历史（非 admin 仅本人）。"""
    stmt = select(AiExecutionLog).where(AiExecutionLog.scene == "ask_data")
    if not user.is_admin:
        stmt = stmt.where(AiExecutionLog.user_id == user.user_id)
    stmt = stmt.order_by(AiExecutionLog.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total