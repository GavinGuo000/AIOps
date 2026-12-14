"""Ollama LLM 实现（HTTP API，可本地可远程，无 GPU 依赖）。

使用 /api/chat（stream=false/true）、/api/tags 探活。
token 统计取 prompt_eval_count / eval_count，缺失时用估算兜底。
"""
from __future__ import annotations

import json
import os
import time
from typing import Iterator, List, Optional

import httpx

from .base import (
    BaseLLM, ChatMessage, ChatResult, LLMConnectionError, LLMError,
    LLMResponseError, LLMTimeoutError, estimate_tokens, messages_to_dicts,
)

DEFAULT_OLLAMA_BASE_URL = "http://ollama:11434"
DEFAULT_OLLAMA_MODEL = "qwen2.5:7b"


class OllamaLLM(BaseLLM):
    """Ollama 供应商实现。"""

    provider = "ollama"

    def __init__(self, model: Optional[str] = None, base_url: Optional[str] = None,
                 temperature: float = 0.7, max_tokens: int = 2048,
                 timeout_seconds: int = 120, client: Optional[httpx.Client] = None):
        super().__init__(
            model=model or os.environ.get("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL),
            temperature=temperature, max_tokens=max_tokens,
            timeout_seconds=timeout_seconds,
        )
        self.base_url = (base_url or os.environ.get("OLLAMA_BASE_URL", DEFAULT_OLLAMA_BASE_URL)).rstrip("/")
        # client 参数用于测试注入（MockTransport）
        self._client = client or httpx.Client(timeout=timeout_seconds)

    def _payload(self, messages: List[ChatMessage], stream: bool,
                 temperature: Optional[float], max_tokens: Optional[int]) -> dict:
        return {
            "model": self.model,
            "messages": messages_to_dicts(messages),
            "stream": stream,
            "options": {
                "temperature": self.temperature if temperature is None else temperature,
                "num_predict": self.max_tokens if max_tokens is None else max_tokens,
            },
        }

    def chat(self, messages: List[ChatMessage],
             temperature: Optional[float] = None,
             max_tokens: Optional[int] = None) -> ChatResult:
        start = time.perf_counter()
        payload = self._payload(messages, False, temperature, max_tokens)
        try:
            resp = self._client.post(f"{self.base_url}/api/chat", json=payload)
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"Ollama 调用超时: {exc}", self.provider, self.model) from exc
        except httpx.HTTPError as exc:
            raise LLMConnectionError(f"Ollama 连接失败: {exc}", self.provider, self.model) from exc
        if resp.status_code != 200:
            raise LLMResponseError(
                f"Ollama 返回错误 {resp.status_code}: {resp.text[:500]}", self.provider, self.model)
        try:
            data = resp.json()
            content = data["message"]["content"]
        except (ValueError, KeyError, TypeError) as exc:
            raise LLMResponseError(f"Ollama 响应格式非法: {exc}", self.provider, self.model) from exc
        prompt_tokens = int(data.get("prompt_eval_count") or 0)
        completion_tokens = int(data.get("eval_count") or 0)
        if not prompt_tokens:
            prompt_tokens = sum(estimate_tokens(m.content) for m in messages)
        if not completion_tokens:
            completion_tokens = estimate_tokens(content)
        return ChatResult(
            content=content, model=self.model, provider=self.provider,
            prompt_tokens=prompt_tokens, completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            latency_ms=self._elapsed_ms(start),
            finish_reason=data.get("done_reason", "stop") or "stop",
            raw=data,
        )

    def stream(self, messages: List[ChatMessage],
               temperature: Optional[float] = None,
               max_tokens: Optional[int] = None) -> Iterator[str]:
        payload = self._payload(messages, True, temperature, max_tokens)
        try:
            with self._client.stream("POST", f"{self.base_url}/api/chat", json=payload) as resp:
                if resp.status_code != 200:
                    raise LLMResponseError(
                        f"Ollama 流式返回错误 {resp.status_code}", self.provider, self.model)
                for line in resp.iter_lines():
                    if not line:
                        continue
                    try:
                        data = json.loads(line)
                    except ValueError as exc:
                        raise LLMResponseError(
                            f"Ollama 流式响应非法 JSON: {exc}", self.provider, self.model) from exc
                    if data.get("error"):
                        raise LLMResponseError(str(data["error"]), self.provider, self.model)
                    chunk = (data.get("message") or {}).get("content", "")
                    if chunk:
                        yield chunk
                    if data.get("done"):
                        break
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"Ollama 流式超时: {exc}", self.provider, self.model) from exc
        except httpx.HTTPError as exc:
            raise LLMConnectionError(f"Ollama 连接失败: {exc}", self.provider, self.model) from exc

    def health_check(self) -> bool:
        try:
            resp = self._client.get(f"{self.base_url}/api/tags", timeout=5)
            return resp.status_code == 200
        except httpx.HTTPError:
            return False

    def close(self) -> None:
        self._client.close()
