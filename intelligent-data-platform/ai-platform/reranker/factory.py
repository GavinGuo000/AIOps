"""Reranker 工厂：none | llm | cross_encoder。"""
from __future__ import annotations

import os
from typing import Optional

from llm.base import BaseLLM

from .base import BaseReranker, RerankError
from .cross_encoder import CrossEncoderReranker
from .llm import LLMReranker
from .none import NoneReranker


def create_reranker(provider: Optional[str] = None,
                    llm: Optional[BaseLLM] = None, **kwargs) -> BaseReranker:
    """创建重排器。

    provider 缺省读 RERANKER_PROVIDER（默认 none）。
    llm 类型必须传入 llm 实例；cross_encoder 走远程 API 配置。
    """
    name = (provider or os.environ.get("RERANKER_PROVIDER", "none")).strip().lower()
    if name == "none":
        return NoneReranker()
    if name == "llm":
        if llm is None:
            raise RerankError("llm 重排器需要传入 llm 实例")
        return LLMReranker(llm=llm, **kwargs)
    if name == "cross_encoder":
        return CrossEncoderReranker(**kwargs)
    raise RerankError(f"未知 Reranker 供应商: {name}，可选: none | llm | cross_encoder")
