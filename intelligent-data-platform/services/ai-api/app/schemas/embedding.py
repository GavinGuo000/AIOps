"""Embedding 配置与向量化 Schema。"""
from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class EmbeddingConfigCreate(BaseModel):
    """创建 Embedding 配置（dim 必须与向量列维度一致）。"""

    name: str = Field(min_length=1, max_length=128)
    provider: Literal["ollama", "openai_compatible", "local"] = "ollama"
    model_name: str = Field(min_length=1, max_length=128)
    dim: int = Field(default=768, ge=1, le=8192)
    version: str = Field(default="v1", max_length=32)
    base_url: str = Field(default="", max_length=512)
    api_key_env: str = Field(default="", max_length=128)
    batch_size: int = Field(default=16, ge=1, le=256)
    enabled: int = Field(default=1, ge=0, le=1)
    is_default: int = Field(default=0, ge=0, le=1)
    remark: str = Field(default="", max_length=512)


class EmbeddingConfigUpdate(BaseModel):
    """更新 Embedding 配置。"""

    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    provider: Optional[Literal["ollama", "openai_compatible", "local"]] = None
    model_name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    dim: Optional[int] = Field(default=None, ge=1, le=8192)
    version: Optional[str] = Field(default=None, max_length=32)
    base_url: Optional[str] = Field(default=None, max_length=512)
    api_key_env: Optional[str] = Field(default=None, max_length=128)
    batch_size: Optional[int] = Field(default=None, ge=1, le=256)
    enabled: Optional[int] = Field(default=None, ge=0, le=1)
    is_default: Optional[int] = Field(default=None, ge=0, le=1)
    remark: Optional[str] = Field(default=None, max_length=512)


class EmbedRequest(BaseModel):
    """批量文本向量化。"""

    texts: List[str] = Field(min_length=1, max_length=256)
    config_id: Optional[int] = None


class ValidateVectorRequest(BaseModel):
    """向量维度校验。"""

    vector: List[float] = Field(min_length=1)
    config_id: Optional[int] = None