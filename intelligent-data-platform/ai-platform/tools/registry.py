"""工具白名单注册表。

Agent 工具调用必须经过 ToolRegistry.execute 且命中白名单（契约 6.6）。
每次调用记录耗时与错误，供执行日志使用。
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional

logger = logging.getLogger(__name__)


class ToolWhitelistError(Exception):
    """工具不在白名单内（对应 40300）。"""


class ToolNotFoundError(Exception):
    """工具未注册。"""


class ToolExecutionError(Exception):
    """工具执行失败。"""


@dataclass
class ToolSpec:
    """工具定义。"""

    name: str
    description: str
    func: Callable
    permission_code: str = ""
    risk_level: str = "low"             # low | medium | high
    requires_confirmation: bool = False


@dataclass
class ToolCallResult:
    """工具调用结果（执行日志载体）。"""

    tool: str
    args: dict
    result: object = None
    error: str = ""
    latency_ms: int = 0
    ok: bool = True


class ToolRegistry:
    """工具注册与白名单执行。"""

    def __init__(self):
        self._tools: Dict[str, ToolSpec] = {}

    def register(self, spec: ToolSpec) -> None:
        self._tools[spec.name] = spec

    def get(self, name: str) -> ToolSpec:
        if name not in self._tools:
            raise ToolNotFoundError(f"工具未注册: {name}")
        return self._tools[name]

    def list_tools(self) -> List[dict]:
        return [
            {"name": s.name, "description": s.description,
             "permission_code": s.permission_code, "risk_level": s.risk_level,
             "requires_confirmation": s.requires_confirmation}
            for s in self._tools.values()
        ]

    def needs_confirmation(self, name: str, allowed: List[str]) -> bool:
        """判断工具是否需要人工确认（白名单内 + 高风险标记）。"""
        if name not in allowed:
            return False
        spec = self._tools.get(name)
        return bool(spec and (spec.requires_confirmation or spec.risk_level == "high"))

    def execute(self, name: str, args: Optional[dict], allowed: List[str],
                user_id: str = "") -> ToolCallResult:
        """白名单内执行工具。越权抛 ToolWhitelistError。"""
        if name not in allowed:
            raise ToolWhitelistError(f"工具 {name} 不在白名单 {allowed} 内")
        spec = self.get(name)
        start = time.perf_counter()
        try:
            result = spec.func(**(args or {}))
            latency = int((time.perf_counter() - start) * 1000)
            logger.info("tool_call ok: tool=%s user=%s latency_ms=%s", name, user_id, latency)
            return ToolCallResult(tool=name, args=args or {}, result=result,
                                  latency_ms=latency)
        except Exception as exc:
            latency = int((time.perf_counter() - start) * 1000)
            logger.exception("tool_call failed: tool=%s user=%s", name, user_id)
            return ToolCallResult(tool=name, args=args or {},
                                  error=f"{type(exc).__name__}: {exc}",
                                  latency_ms=latency, ok=False)
