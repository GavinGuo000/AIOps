"""LLM 模型配置 Schema。"""
from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, Field

from app.schemas.common import ChatMessageIn


class ModelConfigCreate(BaseModel):
    """创建模型配置（密钥只存环境变量名，禁止提交真实密钥）。"""

    name: str = Field(min_length=1, max_length=128)
    provider: Literal["ollama", "openai_compatible"] = "ollama"
    model_name: str = Field(min_length=1, max_length=128)
    base_url: str = Field(default="", max_length=512)
    api_key_env: str = Field(default="", max_length=128)
    temperature: float = Field(default=0.7, ge=0, le=2)
    max_tokens: int = Field(default=2048, ge=1, le=128000)
    timeout_seconds: int = Field(default=120, ge=1, le=600)
    enabled: int = Field(default=1, ge=0, le=1)
    is_default: int = Field(default=0, ge=0, le=1)
    remark: str = Field(default="", max_length=512)


class ModelConfigUpdate(BaseModel):
    """更新模型配置（仅提交需要修改的字段）。"""

    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    provider: Optional[Literal["ollama", "openai_compatible"]] = None
    model_name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    base_url: Optional[str] = Field(default=None, max_length=512)
    api_key_env: Optional[str] = Field(default=None, max_length=128)
    temperature: Optional[float] = Field(default=None, ge=0, le=2)
    max_tokens: Optional[int] = Field(default=None, ge=1, le=128000)
    timeout_seconds: Optional[int] = Field(default=None, ge=1, le=600)
    enabled: Optional[int] = Field(default=None, ge=0, le=1)
    is_default: Optional[int] = Field(default=None, ge=0, le=1)
    remark: Optional[str] = Field(default=None, max_length=512)


class ModelChatRequest(BaseModel):
    """模型直连对话（调试/验证）。"""

    messages: List[ChatMessageIn] = Field(min_length=1, max_length=50)
    temperature: Optional[float] = Field(default=None, ge=0, le=2)
    max_tokens: Optional[int] = Field(default=None, ge=1, le=128000)