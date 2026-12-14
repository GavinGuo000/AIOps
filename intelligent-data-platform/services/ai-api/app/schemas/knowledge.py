"""知识库与文档 Schema。"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class KnowledgeBaseCreate(BaseModel):
    """创建知识库（id 即向量 collection 标识）。"""

    name: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=2, max_length=64, pattern=r"^[a-z0-9_]+$")
    description: str = ""
    embedding_config_id: Optional[int] = None
    chunk_size: int = Field(default=500, ge=50, le=4000)
    chunk_overlap: int = Field(default=50, ge=0, le=1000)


class KnowledgeBaseUpdate(BaseModel):
    """更新知识库。"""

    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    description: Optional[str] = None
    embedding_config_id: Optional[int] = None
    chunk_size: Optional[int] = Field(default=None, ge=50, le=4000)
    chunk_overlap: Optional[int] = Field(default=None, ge=0, le=1000)
    status: Optional[Literal["active", "disabled"]] = None