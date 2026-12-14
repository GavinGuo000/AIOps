"""提示词模板管理包。"""
from .manager import PromptError, PromptManager
from .templates import DEFAULT_TEMPLATES

__all__ = ["PromptError", "PromptManager", "DEFAULT_TEMPLATES"]
