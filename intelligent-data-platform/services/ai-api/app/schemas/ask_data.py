"""智能问数 Schema。"""
from __future__ import annotations

from typing import Dict, List, Optional

from pydantic import BaseModel, Field


class AskDataRequestSchema(BaseModel):
    """问数请求（用户身份从 JWT 注入，不信任请求体声明）。"""

    question: str = Field(min_length=1, max_length=4000)
    database: str = Field(default="ads", max_length=64)
    tables: Optional[List[str]] = Field(default=None, max_length=50)
    max_rows: int = Field(default=1000, ge=1, le=10000)
    timeout_seconds: int = Field(default=30, ge=1, le=300)
    model_config_id: Optional[int] = None
    sensitive_columns: Optional[Dict[str, str]] = Field(
        default=None, description="显式敏感列：列名 → 脱敏类型")