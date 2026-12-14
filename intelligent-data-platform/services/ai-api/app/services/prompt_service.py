"""提示词模板服务：CRUD + 内置模板列表。

版本规则：content 变更且未显式指定 version 时自动 +1；
variables 缺省从 content 占位符自动解析（string.Formatter）；
写操作后清空装配缓存，运行时 PromptManager 按新模板重建。
"""
from __future__ import annotations

import string

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.ai import AiPrompt, to_dict
from app.schemas.prompt import PromptCreate, PromptUpdate
from app.services import assembly
from app.services.common import apply_update, check_unique, get_or_404, paginate, soft_delete


def parse_variables(content: str) -> list:
    """解析模板占位符变量名（去重排序）。"""
    return sorted({
        fname for _, fname, _, _ in string.Formatter().parse(content) if fname
    })


def list_prompts(db: Session, page: int, size: int, scene: str = "") -> tuple:
    stmt = select(AiPrompt).where(AiPrompt.deleted == 0)
    if scene:
        stmt = stmt.where(AiPrompt.scene == scene)
    stmt = stmt.order_by(AiPrompt.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


def get_prompt(db: Session, prompt_id: int) -> dict:
    return to_dict(get_or_404(db, AiPrompt, prompt_id, "提示词模板"))


def create_prompt(db: Session, data: PromptCreate, user_id: str) -> dict:
    check_unique(db, AiPrompt, "code", data.code, label="模板编码")
    row = AiPrompt(**data.model_dump(exclude={"variables"}))
    row.variables = data.variables if data.variables is not None else parse_variables(data.content)
    row.create_by = user_id
    row.update_by = user_id
    db.add(row)
    db.commit()
    db.refresh(row)
    assembly.invalidate()
    return to_dict(row)


def update_prompt(db: Session, prompt_id: int, data: PromptUpdate, user_id: str) -> dict:
    row = get_or_404(db, AiPrompt, prompt_id, "提示词模板")
    content_changed = data.content is not None and data.content != row.content
    if content_changed and data.version is None:
        row.version += 1  # 内容变更自动升版
    if content_changed and data.variables is None:
        row.variables = parse_variables(data.content)
    apply_update(row, data.model_dump(), user_id)
    db.commit()
    db.refresh(row)
    assembly.invalidate()
    return to_dict(row)


def delete_prompt(db: Session, prompt_id: int, user_id: str) -> None:
    row = get_or_404(db, AiPrompt, prompt_id, "提示词模板")
    soft_delete(row, user_id)
    db.commit()
    assembly.invalidate()


def list_templates(db: Session) -> list:
    """内置模板 + 数据库覆盖（source 标记来源）。"""
    manager = assembly.get_prompt_manager(db)
    custom_codes = {
        r[0] for r in db.execute(
            select(AiPrompt.code).where(AiPrompt.deleted == 0, AiPrompt.enabled == 1)
        ).all()
    }
    result = []
    for item in manager.list_templates():
        code = item["code"]
        result.append({
            "code": code,
            "content": manager.get_template(code),
            "variables": item["variables"],
            "source": "custom" if code in custom_codes else "builtin",
        })
    return result