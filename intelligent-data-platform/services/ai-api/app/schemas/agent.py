"""Agent 运行与人工确认 Schema。"""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class AgentRunRequest(BaseModel):
    """运行 Agent（thread_id 缺省自动生成；人工确认场景返回 waiting_confirm）。"""

    question: str = Field(min_length=1, max_length=4000)
    thread_id: Optional[str] = Field(default=None, max_length=64)
    kb_id: Optional[int] = None
    database: str = Field(default="ads", max_length=64)
    sql: Optional[str] = Field(default=None, max_length=8000)
    extra_state: dict = Field(default_factory=dict)


class AgentConfirmRequest(BaseModel):
    """人工确认（同意/拒绝 + 反馈）。"""

    thread_id: str = Field(min_length=1, max_length=64)
    approved: bool
    feedback: str = Field(default="", max_length=2000)


class AgentUpsertRequest(BaseModel):
    """Agent 创建/更新（工作流设计器保存载荷）。"""

    name: Optional[str] = Field(default=None, max_length=128)
    code: Optional[str] = Field(default=None, min_length=2, max_length=64,
                                pattern=r"^[a-z][a-z0-9_]*$")
    description: Optional[str] = None
    model_config_id: Optional[int] = None
    system_prompt: Optional[str] = None
    tool_whitelist: Optional[list] = None
    workflow: Optional[dict] = None  # {nodes: [...], edges: [...]}
    max_steps: Optional[int] = Field(default=None, ge=1, le=50)
    require_confirmation: Optional[int] = Field(default=None, ge=0, le=1)
    enabled: Optional[int] = Field(default=None, ge=0, le=1)