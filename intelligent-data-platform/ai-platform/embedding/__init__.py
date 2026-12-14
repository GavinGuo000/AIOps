"""Embedding 统一接口包：ollama / openai_compatible / local 实现 + 工厂（惰性导出）。"""
from compat import make_lazy_getter

_LAZY = {
    "BaseEmbedder": ".base", "EmbeddingResult": ".base", "EmbeddingError": ".base",
    "EmbeddingConnectionError": ".base", "EmbeddingDimensionError": ".base",
    "l2_normalize": ".base", "validate_dim": ".base",
    "create_embedder": ".factory", "list_providers": ".factory",
    "register_provider": ".factory", "registered_versions": ".factory",
    "LocalHashingEmbedder": ".local", "OllamaEmbedder": ".ollama",
    "OpenAICompatibleEmbedder": ".openai_compatible",
}

__getattr__ = make_lazy_getter(__name__, _LAZY)

__all__ = list(_LAZY.keys())
