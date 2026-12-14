"""LLM 统一接口定义。

所有供应商实现（ollama / openai_compatible）必须实现 BaseLLM：
- chat：同步对话，返回内容 + token 统计 + 耗时；
- stream：流式对话，逐段产出文本增量；
- health_check：连通性探测；
- 异常统一抛出 LLMError 子类，禁止吞异常。

密钥一律从环境变量读取，禁止硬编码。
"""
from __future__ import annotations

import abc
import time
from dataclasses import dataclass, field
from typing import Iterator, List, Optional


class LLMError(Exception):
    """LLM 调用基础异常。"""

    def __init__(self, message: str, provider: str = "", model: str = ""):
        super().__init__(message)
        self.provider = provider
        self.model = model


class LLMConnectionError(LLMError):
    """服务不可达 / 连接失败（对应统一错误码 50300）。"""


class LLMTimeoutError(LLMError):
    """调用超时。"""


class LLMResponseError(LLMError):
    """响应格式非法或供应商返回错误。"""


class LLMAuthError(LLMError):
    """认证失败（密钥缺失或无效，对应 40100）。"""


@dataclass
class ChatMessage:
    """对话消息。role: system | user | assistant。"""

    role: str
    content: str

    def to_dict(self) -> dict:
        return {"role": self.role, "content": self.content}


@dataclass
class ChatResult:
    """对话结果：内容 + token 统计 + 耗时。"""

    content: str
    model: str
    provider: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    latency_ms: int = 0
    finish_reason: str = "stop"
    raw: dict = field(default_factory=dict)


def estimate_tokens(text: str) -> int:
    """估算 token 数（供应商未返回 usage 时的兜底）。

    经验规则：CJK 字符约 1 字/token，其余约 4 字符/token。
    """
    if not text:
        return 0
    cjk = sum(1 for ch in text if "\u4e00" <= ch <= "\u9fff")
    other = len(text) - cjk
    return cjk + max(1, other // 4) if other else cjk


def messages_to_dicts(messages: List[ChatMessage]) -> List[dict]:
    """消息列表转供应商通用 dict 列表。"""
    return [m.to_dict() for m in messages]


class BaseLLM(abc.ABC):
    """LLM 统一接口。业务代码只依赖本接口，不绑定具体供应商。"""

    provider: str = "base"

    def __init__(self, model: str, temperature: float = 0.7,
                 max_tokens: int = 2048, timeout_seconds: int = 120):
        self.model = model
        self.temperature = temperature
        self.max_tokens = max_tokens
        self.timeout_seconds = timeout_seconds

    @abc.abstractmethod
    def chat(self, messages: List[ChatMessage],
             temperature: Optional[float] = None,
             max_tokens: Optional[int] = None) -> ChatResult:
        """同步对话。失败抛 LLMError 子类。"""

    @abc.abstractmethod
    def stream(self, messages: List[ChatMessage],
               temperature: Optional[float] = None,
               max_tokens: Optional[int] = None) -> Iterator[str]:
        """流式对话，逐段产出文本增量。"""

    @abc.abstractmethod
    def health_check(self) -> bool:
        """连通性探测：可达返回 True，不可达返回 False（不抛异常）。"""

    def count_tokens(self, text: str) -> int:
        """token 估算（统一兜底实现）。"""
        return estimate_tokens(text)

    def close(self) -> None:
        """释放底层连接（默认无操作）。"""

    # ---- 内部工具 ----
    def _elapsed_ms(self, start: float) -> int:
        return int((time.perf_counter() - start) * 1000)
