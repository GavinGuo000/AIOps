"""提示词模板路由：CRUD + 内置模板列表。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.prompt import PromptCreate, PromptUpdate
from app.services import prompt_service

router = APIRouter(prefix="/prompts", tags=["提示词模板"],
                   dependencies=[Depends(get_current_user)])


@router.get("", summary="模板分页列表")
def list_prompts(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep,
                 scene: str = Query("", description="按场景过滤")):
    records, total = prompt_service.list_prompts(db, page.page, page.size, scene)
    return R.page(records, total, page.page, page.size)


@router.post("", summary="创建模板")
def create_prompt(data: PromptCreate, db: Session = DbDep,
                  user: CurrentUser = CurrentUserDep):
    return R.ok(prompt_service.create_prompt(db, data, user.user_id))


@router.get("/templates", summary="内置模板列表（含数据库覆盖标记）")
def list_templates(db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(prompt_service.list_templates(db))


@router.get("/{prompt_id}", summary="模板详情")
def get_prompt(prompt_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(prompt_service.get_prompt(db, prompt_id))


@router.put("/{prompt_id}", summary="更新模板（content 变更自动升版）")
def update_prompt(prompt_id: int, data: PromptUpdate, db: Session = DbDep,
                  user: CurrentUser = CurrentUserDep):
    return R.ok(prompt_service.update_prompt(db, prompt_id, data, user.user_id))


@router.delete("/{prompt_id}", summary="删除模板（逻辑删除）")
def delete_prompt(prompt_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    prompt_service.delete_prompt(db, prompt_id, user.user_id)
    return R.ok()