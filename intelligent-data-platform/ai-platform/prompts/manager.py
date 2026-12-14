"""提示词模板管理：内置模板 + 运行时覆盖（ai_prompt 表）+ 安全渲染。"""
from __future__ import annotations

import string
from typing import Dict, List, Optional

from .templates import DEFAULT_TEMPLATES


class PromptError(Exception):
    """模板缺失或变量缺失。"""


class PromptManager:
    """模板管理器。

    overrides 用于注入数据库中的启用模板（code → content），
    未覆盖的 code 回退内置模板。
    """

    def __init__(self, overrides: Optional[Dict[str, str]] = None):
        self._templates: Dict[str, str] = dict(DEFAULT_TEMPLATES)
        if overrides:
            self._templates.update(overrides)

    def set_template(self, code: str, content: str) -> None:
        """注册/覆盖模板。"""
        self._templates[code] = content

    def get_template(self, code: str) -> str:
        if code not in self._templates:
            raise PromptError(f"提示词模板不存在: {code}")
        return self._templates[code]

    def list_templates(self) -> List[dict]:
        """列出模板及变量。"""
        return [
            {"code": code, "variables": self.variables(code)}
            for code in sorted(self._templates.keys())
        ]

    def variables(self, code: str) -> List[str]:
        """解析模板占位符变量名。"""
        content = self.get_template(code)
        return sorted({
            fname for _, fname, _, _ in string.Formatter().parse(content)
            if fname
        })

    def render(self, code: str, **kwargs) -> str:
        """渲染模板；缺少变量时抛 PromptError（禁止静默产出残缺 Prompt）。"""
        content = self.get_template(code)
        required = self.variables(code)
        missing = [v for v in required if v not in kwargs]
        if missing:
            raise PromptError(f"模板 {code} 缺少变量: {missing}")
        return content.format(**{k: kwargs[k] for k in required})
