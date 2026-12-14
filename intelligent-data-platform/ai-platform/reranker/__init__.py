"""Reranker 包：none / llm / cross_encoder 可选实现（惰性导出）。"""
from compat import make_lazy_getter

_LAZY = {
    "BaseReranker": ".base", "RerankCandidate": ".base", "RerankError": ".base",
    "NoneReranker": ".none", "LLMReranker": ".llm",
    "CrossEncoderReranker": ".cross_encoder", "create_reranker": ".factory",
}

__getattr__ = make_lazy_getter(__name__, _LAZY)

__all__ = list(_LAZY.keys())
