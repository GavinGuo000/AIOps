"""对话会话 Schema。"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class SessionCreate(BaseModel):
    """创建会话（可绑定 Agent/知识库/模型）。"""

    title: str = Field(default="新会话", max_length=256)
    agent_code: str = Field(default="", max_length=64)
    kb_id: Optional[int] = None
    model_config_id: Optional[int] = None


class SessionUpdate(BaseModel):
    """更新会话标题。"""

    title: str = Field(min_length=1, max_length=256)


class SendMessageRequest(BaseModel):
    """发送用户消息（服务端生成 assistant 回复）。"""

    content: str = Field(min_length=1, max_length=8000)


class FeedbackRequest(BaseModel):
    """消息反馈（1 赞 / -1 踩，落执行日志与 Langfuse）。"""

    score: Literal[1, -1]
    comment: str = Field(default="", max_length=2000)