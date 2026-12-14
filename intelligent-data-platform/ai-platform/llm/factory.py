"""LLM 供应商工厂：按配置/环境变量创建统一接口实例。

业务代码通过 create_llm 获取 BaseLLM，不直接依赖具体供应商类。
"""
from __future__ import annotations

import os
from typing import Optional

from .base import BaseLLM, LLMError
from .ollama import OllamaLLM
from .openai_compatible import OpenAICompatibleLLM

# 供应商注册表（新增供应商在此注册）
_PROVIDERS = {
    "ollama": OllamaLLM,
    "openai_compatible": OpenAICompatibleLLM,
}


def register_provider(name: str, cls: type) -> None:
    """注册自定义供应商实现（必须继承 BaseLLM）。"""
    if not issubclass(cls, BaseLLM):
        raise LLMError(f"供应商 {name} 必须继承 BaseLLM")
    _PROVIDERS[name] = cls


def list_providers() -> list:
    """列出已注册供应商。"""
    return sorted(_PROVIDERS.keys())


def create_llm(provider: Optional[str] = None, model: Optional[str] = None,
               base_url: Optional[str] = None, api_key_env: Optional[str] = None,
               temperature: float = 0.7, max_tokens: int = 2048,
               timeout_seconds: int = 120, **kwargs) -> BaseLLM:
    """创建 LLM 实例。

    provider 缺省读环境变量 LLM_PROVIDER（默认 ollama）。
    openai_compatible 的密钥从 api_key_env 指定的环境变量读取。
    """
    name = (provider or os.environ.get("LLM_PROVIDER", "ollama")).strip().lower()
    if name not in _PROVIDERS:
        raise LLMError(f"未知 LLM 供应商: {name}，可选: {list_providers()}")
    cls = _PROVIDERS[name]
    if cls is OpenAICompatibleLLM:
        return cls(model=model, base_url=base_url,
                   api_key_env=api_key_env or "OPENAI_COMPATIBLE_API_KEY",
                   temperature=temperature, max_tokens=max_tokens,
                   timeout_seconds=timeout_seconds, **kwargs)
    return cls(model=model, base_url=base_url, temperature=temperature,
               max_tokens=max_tokens, timeout_seconds=timeout_seconds, **kwargs)
