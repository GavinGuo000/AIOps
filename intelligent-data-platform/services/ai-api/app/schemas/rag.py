"""RAG 查询 Schema。"""
from __future__ import annotations

from typing import List, Optional

from pydantic import BaseModel, Field

from app.schemas.common import ChatMessageIn


class RagQueryRequest(BaseModel):
    """RAG 查询（Top-K/阈值/文档过滤/多轮对话/改写/重排）。"""

    kb_id: int = Field(description="知识库 id（向量 collection 标识）")
    question: str = Field(min_length=1, max_length=4000)
    top_k: int = Field(default=5, ge=1, le=50)
    score_threshold: Optional[float] = Field(default=None, ge=-1, le=1)
    document_ids: Optional[List[int]] = Field(default=None, max_length=100)
    history: List[ChatMessageIn] = Field(default_factory=list, max_length=20)
    rewrite: bool = True
    rerank: bool = True
    max_context_chars: int = Field(default=6000, ge=500, le=32000)
    model_config_id: Optional[int] = None
    embedding_config_id: Optional[int] = None