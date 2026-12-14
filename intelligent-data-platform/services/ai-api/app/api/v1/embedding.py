"""Embedding 路由：配置 CRUD + 批量向量化 + 维度校验。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, PageDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.embedding import (
    EmbeddingConfigCreate, EmbeddingConfigUpdate, EmbedRequest, ValidateVectorRequest,
)
from app.services import embedding_service

router = APIRouter(prefix="/embedding", tags=["Embedding"],
                   dependencies=[Depends(get_current_user)])


@router.get("/configs", summary="Embedding 配置分页列表")
def list_configs(page: PageDep, db: Session = DbDep, user: CurrentUser = CurrentUserDep,
                 keyword: str = Query("", description="名称/模型名模糊搜索")):
    records, total = embedding_service.list_configs(db, page.page, page.size, keyword)
    return R.page(records, total, page.page, page.size)


@router.post("/configs", summary="创建 Embedding 配置")
def create_config(data: EmbeddingConfigCreate, db: Session = DbDep,
                  user: CurrentUser = CurrentUserDep):
    return R.ok(embedding_service.create_config(db, data, user.user_id))


@router.get("/configs/{config_id}", summary="Embedding 配置详情")
def get_config(config_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(embedding_service.get_config(db, config_id))


@router.put("/configs/{config_id}", summary="更新 Embedding 配置")
def update_config(config_id: int, data: EmbeddingConfigUpdate, db: Session = DbDep,
                  user: CurrentUser = CurrentUserDep):
    return R.ok(embedding_service.update_config(db, config_id, data, user.user_id))


@router.delete("/configs/{config_id}", summary="删除 Embedding 配置（逻辑删除）")
def delete_config(config_id: int, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    embedding_service.delete_config(db, config_id, user.user_id)
    return R.ok()


@router.post("/embed", summary="批量文本向量化")
def embed(req: EmbedRequest, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(embedding_service.embed(db, req, user.user_id))


@router.post("/validate", summary="向量维度校验")
def validate(req: ValidateVectorRequest, db: Session = DbDep,
             user: CurrentUser = CurrentUserDep):
    return R.ok(embedding_service.validate_vector(db, req, user.user_id))