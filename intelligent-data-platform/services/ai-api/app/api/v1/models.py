"""LLM 模型配置路由：CRUD + 连通性测试 + 直连对话。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.model import ModelChatRequest, ModelConfigCreate, ModelConfigUpdate
from app.services import model_service

router = APIRouter(prefix="/models", tags=["模型配置"],
                   dependencies=[Depends(get_current_user)])


@router.get("", summary="模型配置分页列表")
def list_models(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep,
                keyword: str = Query("", description="名称/模型名模糊搜索")):
    records, total = model_service.list_models(db, page.page, page.size, keyword)
    return R.page(records, total, page.page, page.size)


@router.post("", summary="创建模型配置")
def create_model(data: ModelConfigCreate, db: Session = DbDep,
                 user: CurrentUser = CurrentUserDep):
    return R.ok(model_service.create_model(db, data, user.user_id))


@router.get("/{config_id}", summary="模型配置详情")
def get_model(config_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(model_service.get_model(db, config_id))


@router.put("/{config_id}", summary="更新模型配置")
def update_model(config_id: int, data: ModelConfigUpdate, db: Session = DbDep,
                 user: CurrentUser = CurrentUserDep):
    return R.ok(model_service.update_model(db, config_id, data, user.user_id))


@router.delete("/{config_id}", summary="删除模型配置（逻辑删除）")
def delete_model(config_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    model_service.delete_model(db, config_id, user.user_id)
    return R.ok()


@router.post("/{config_id}/test", summary="模型连通性测试")
def test_model(config_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(model_service.test_model(db, config_id, user.user_id))


@router.post("/{config_id}/chat", summary="模型直连对话（调试）")
def chat(config_id: int, req: ModelChatRequest, db: Session = DbDep,
         user: CurrentUser = CurrentUserDep):
    return R.ok(model_service.chat(db, config_id, req, user.user_id))