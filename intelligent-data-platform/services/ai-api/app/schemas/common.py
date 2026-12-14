"""公共 Schema：对话消息等复用结构。"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ChatMessageIn(BaseModel):
    """对话消息（多轮历史/模型直连调用）。"""

    role: Literal["system", "user", "assistant"] = "user"
    content: str = Field(min_length=1, max_length=32000)