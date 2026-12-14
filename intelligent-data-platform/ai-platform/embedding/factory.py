"""Embedding 供应商工厂与版本注册表。"""
from __future__ import annotations

import os
from typing import Dict, Optional

from .base import BaseEmbedder, EmbeddingError
from .local import LocalHashingEmbedder
from .ollama import OllamaEmbedder
from .openai_compatible import OpenAICompatibleEmbedder

_PROVIDERS = {
    "ollama": OllamaEmbedder,
    "openai_compatible": OpenAICompatibleEmbedder,
    "local": LocalHashingEmbedder,
}

# 版本注册表：key=(provider, model, version)，用于追踪在用向量模型版本
_VERSION_REGISTRY: Dict[tuple, BaseEmbedder] = {}


def register_provider(name: str, cls: type) -> None:
    """注册自定义 Embedding 供应商。"""
    if not issubclass(cls, BaseEmbedder):
        raise EmbeddingError(f"供应商 {name} 必须继承 BaseEmbedder")
    _PROVIDERS[name] = cls


def list_providers() -> list:
    return sorted(_PROVIDERS.keys())


def create_embedder(provider: Optional[str] = None, model: Optional[str] = None,
                    base_url: Optional[str] = None, dim: Optional[int] = None,
                    version: str = "v1", batch_size: int = 16,
                    api_key_env: Optional[str] = None,
                    timeout_seconds: int = 60, **kwargs) -> BaseEmbedder:
    """创建 Embedding 实例。

    provider 缺省读 EMBEDDING_PROVIDER（默认 ollama）；
    dim 缺省读 EMBEDDING_DIM（默认 768），必须与向量列维度一致。
    """
    name = (provider or os.environ.get("EMBEDDING_PROVIDER", "ollama")).strip().lower()
    if name not in _PROVIDERS:
        raise EmbeddingError(f"未知 Embedding 供应商: {name}，可选: {list_providers()}")
    expected_dim = int(dim if dim is not None else os.environ.get("EMBEDDING_DIM", "768"))
    cls = _PROVIDERS[name]
    if cls is OpenAICompatibleEmbedder:
        embedder = cls(model=model, base_url=base_url, dim=expected_dim, version=version,
                       batch_size=batch_size, api_key_env=api_key_env or "OPENAI_COMPATIBLE_API_KEY",
                       timeout_seconds=timeout_seconds, **kwargs)
    elif cls is LocalHashingEmbedder:
        embedder = cls(model=model or "hashing-v1", dim=expected_dim, version=version,
                       batch_size=batch_size, **kwargs)
    else:
        embedder = cls(model=model, base_url=base_url, dim=expected_dim, version=version,
                       batch_size=batch_size, timeout_seconds=timeout_seconds, **kwargs)
    _VERSION_REGISTRY[(embedder.provider, embedder.model, embedder.version)] = embedder
    return embedder


def registered_versions() -> list:
    """列出已创建的 (provider, model, version) 组合（版本管理）。"""
    return [
        {"provider": k[0], "model": k[1], "version": k[2]}
        for k in sorted(_VERSION_REGISTRY.keys())
    ]
