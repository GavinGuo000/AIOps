"""LLM 统一接口包：base 接口 + ollama / openai_compatible 实现 + 工厂。

惰性导出：仅在实际访问供应商类时才导入 httpx 相关实现。
"""
from compat import make_lazy_getter

_LAZY = {
    "BaseLLM": ".base", "ChatMessage": ".base", "ChatResult": ".base",
    "LLMError": ".base", "LLMConnectionError": ".base", "LLMTimeoutError": ".base",
    "LLMResponseError": ".base", "LLMAuthError": ".base", "estimate_tokens": ".base",
    "create_llm": ".factory", "list_providers": ".factory", "register_provider": ".factory",
    "OllamaLLM": ".ollama", "OpenAICompatibleLLM": ".openai_compatible",
}

__getattr__ = make_lazy_getter(__name__, _LAZY)

__all__ = list(_LAZY.keys())
