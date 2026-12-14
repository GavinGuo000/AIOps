"""v1 路由聚合（统一前缀 /api/v1 由 main.py 挂载）。"""
from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import (
    agents, ask_data, chat, documents, embedding, knowledge_bases, logs, models,
    prompts, rag,
)

api_router = APIRouter()
api_router.include_router(models.router)
api_router.include_router(embedding.router)
api_router.include_router(knowledge_bases.router)
api_router.include_router(documents.router)
api_router.include_router(rag.router)
api_router.include_router(agents.router)
api_router.include_router(ask_data.router)
api_router.include_router(chat.router)
api_router.include_router(prompts.router)
api_router.include_router(logs.router)