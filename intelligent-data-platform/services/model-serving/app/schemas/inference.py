"""推理请求 Schema（pydantic v2；入参兼容 camelCase 与 snake_case）。"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class PredictRequest(CamelModel):
    """预测请求：modelId 或 modelName 二选一；features 为记录数组（dict 或 list）。"""

    model_id: int | None = None
    model_name: str | None = None
    model_version: str | None = None
    features: list[Any] = Field(min_length=1)
    write_to_doris: bool = False