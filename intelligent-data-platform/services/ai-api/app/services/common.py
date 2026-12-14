"""服务层公共工具：404 读取 / 分页 / 唯一校验 / 更新应用。"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, List, Optional, Tuple, Type

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.core.response import BizError, CODE_BAD_REQUEST, CODE_NOT_FOUND
from app.models.ai import Base


def get_or_404(db: Session, model: Type[Base], obj_id: int,
               label: str = "资源") -> Base:
    """按 id 读取未删除记录，不存在抛 40400。"""
    obj = db.get(model, obj_id)
    if obj is None or getattr(obj, "deleted", 0) == 1:
        raise BizError(CODE_NOT_FOUND, f"{label}不存在: {obj_id}")
    return obj


def paginate(db: Session, stmt: Select, page: int, size: int) -> Tuple[List[Any], int]:
    """执行分页查询，返回 (records, total)。"""
    count_stmt = select(func.count()).select_from(stmt.order_by(None).subquery())
    total = int(db.execute(count_stmt).scalar() or 0)
    rows = db.execute(stmt.offset((page - 1) * size).limit(size)).scalars().all()
    return list(rows), total


def check_unique(db: Session, model: Type[Base], field: str, value: Any,
                 exclude_id: Optional[int] = None, label: str = "名称") -> None:
    """唯一性预检查（未删除范围内），冲突抛 40000。"""
    stmt = select(model.id).where(
        getattr(model, field) == value, model.deleted == 0)
    if exclude_id is not None:
        stmt = stmt.where(model.id != exclude_id)
    if db.execute(stmt).first() is not None:
        raise BizError(CODE_BAD_REQUEST, f"{label}已存在: {value}")


def apply_update(obj: Base, data: dict, operator: str) -> bool:
    """应用非 None 更新字段；返回是否有变更。"""
    changed = False
    for key, value in data.items():
        if value is None:
            continue
        if getattr(obj, key) != value:
            setattr(obj, key, value)
            changed = True
    if changed:
        obj.update_by = operator
        obj.update_time = datetime.now(timezone.utc)
    return changed


def soft_delete(obj: Base, operator: str) -> None:
    """逻辑删除（deleted=1）。"""
    obj.deleted = 1
    obj.update_by = operator
    obj.update_time = datetime.now(timezone.utc)