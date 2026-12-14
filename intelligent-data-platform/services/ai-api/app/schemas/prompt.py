"""提示词模板 Schema。"""
from __future__ import annotations

from typing import List, Optional

from pydantic import BaseModel, Field


class PromptCreate(BaseModel):
    """创建模板（variables 缺省从 content 占位符自动解析）。"""

    name: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=1, max_length=64, pattern=r"^[a-z0-9_]+$")
    scene: str = Field(default="rag", max_length=32)
    content: str = Field(min_length=1)
    variables: Optional[List[str]] = None
    version: int = Field(default=1, ge=1)
    enabled: int = Field(default=1, ge=0, le=1)


class PromptUpdate(BaseModel):
    """更新模板（content 变更且未显式指定 version 时自动 +1）。"""

    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    scene: Optional[str] = Field(default=None, max_length=32)
    content: Optional[str] = Field(default=None, min_length=1)
    variables: Optional[List[str]] = None
    version: Optional[int] = Field(default=None, ge=1)
    enabled: Optional[int] = Field(default=None, ge=0, le=1)