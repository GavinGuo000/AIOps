"""OpenAI 兼容 API LLM 实现（/chat/completions，SSE 流式）。

密钥从环境变量读取（默认 OPENAI_COMPATIBLE_API_KEY），禁止硬编码。
可对接任意 OpenAI 兼容远程服务；无 GPU 环境不得依赖 vLLM 本地推理。
"""
from __future__ import annotations

import json
import os
import time
from typing import Iterator, List, Optional

import httpx

from .base import (
    BaseLLM, ChatMessage, ChatResult, LLMAuthError, LLMConnectionError,
    LLMResponseError, LLMTimeoutError, estimate_tokens, messages_to_dicts,
)


class OpenAICompatibleLLM(BaseLLM):
    """OpenAI 兼容供应商实现。"""

    provider = "openai_compatible"

    def __init__(self, model: Optional[str] = None, base_url: Optional[str] = None,
                 api_key: Optional[str] = None, api_key_env: str = "OPENAI_COMPATIBLE_API_KEY",
                 temperature: float = 0.7, max_tokens: int = 2048,
                 timeout_seconds: int = 120, client: Optional[httpx.Client] = None):
        super().__init__(
            model=model or os.environ.get("OPENAI_COMPATIBLE_MODEL", ""),
            temperature=temperature, max_tokens=max_tokens,
            timeout_seconds=timeout_seconds,
        )
        self.base_url = (base_url or os.environ.get("OPENAI_COMPATIBLE_BASE_URL", "")).rstrip("/")
        # 密钥优先取显式传入（来自安全配置），否则读环境变量
        self.api_key = api_key if api_key is not None else os.environ.get(api_key_env, "")
        self.api_key_env = api_key_env
        self._client = client or httpx.Client(timeout=timeout_seconds)

    def _headers(self) -> dict:
        if not self.api_key:
            raise LLMAuthError(
                f"缺少 API Key：请设置环境变量 {self.api_key_env}", self.provider, self.model)
        return {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}

    def _check_config(self) -> None:
        if not self.base_url:
            raise LLMConnectionError(
                "未配置 OPENAI_COMPATIBLE_BASE_URL", self.provider, self.model)
        if not self.model:
            raise LLMResponseError(
                "未配置 OPENAI_COMPATIBLE_MODEL", self.provider, self.model)

    def _payload(self, messages: List[ChatMessage], stream: bool,
                 temperature: Optional[float], max_tokens: Optional[int]) -> dict:
        return {
            "model": self.model,
            "messages": messages_to_dicts(messages),
            "stream": stream,
            "temperature": self.temperature if temperature is None else temperature,
            "max_tokens": self.max_tokens if max_tokens is None else max_tokens,
        }

    def chat(self, messages: List[ChatMessage],
             temperature: Optional[float] = None,
             max_tokens: Optional[int] = None) -> ChatResult:
        self._check_config()
        start = time.perf_counter()
        payload = self._payload(messages, False, temperature, max_tokens)
        try:
            resp = self._client.post(f"{self.base_url}/chat/completions",
                                     json=payload, headers=self._headers())
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"OpenAI 兼容 API 超时: {exc}", self.provider, self.model) from exc
        except httpx.HTTPError as exc:
            raise LLMConnectionError(f"OpenAI 兼容 API 连接失败: {exc}", self.provider, self.model) from exc
        if resp.status_code in (401, 403):
            raise LLMAuthError(f"认证失败 {resp.status_code}", self.provider, self.model)
        if resp.status_code != 200:
            raise LLMResponseError(
                f"API 返回错误 {resp.status_code}: {resp.text[:500]}", self.provider, self.model)
        try:
            data = resp.json()
            choice = data["choices"][0]
            content = choice["message"]["content"] or ""
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise LLMResponseError(f"响应格式非法: {exc}", self.provider, self.model) from exc
        usage = data.get("usage") or {}
        prompt_tokens = int(usage.get("prompt_tokens") or 0)
        completion_tokens = int(usage.get("completion_tokens") or 0)
        if not prompt_tokens:
            prompt_tokens = sum(estimate_tokens(m.content) for m in messages)
        if not completion_tokens:
            completion_tokens = estimate_tokens(content)
        return ChatResult(
            content=content, model=data.get("model", self.model), provider=self.provider,
            prompt_tokens=prompt_tokens, completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            latency_ms=self._elapsed_ms(start),
            finish_reason=choice.get("finish_reason", "stop") or "stop",
            raw=data,
        )

    def stream(self, messages: List[ChatMessage],
               temperature: Optional[float] = None,
               max_tokens: Optional[int] = None) -> Iterator[str]:
        self._check_config()
        payload = self._payload(messages, True, temperature, max_tokens)
        try:
            with self._client.stream("POST", f"{self.base_url}/chat/completions",
                                     json=payload, headers=self._headers()) as resp:
                if resp.status_code in (401, 403):
                    raise LLMAuthError(f"认证失败 {resp.status_code}", self.provider, self.model)
                if resp.status_code != 200:
                    raise LLMResponseError(
                        f"流式返回错误 {resp.status_code}", self.provider, self.model)
                for line in resp.iter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    data_str = line[len("data:"):].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        data = json.loads(data_str)
                    except ValueError as exc:
                        raise LLMResponseError(
                            f"流式响应非法 JSON: {exc}", self.provider, self.model) from exc
                    choices = data.get("choices") or []
                    if choices:
                        chunk = (choices[0].get("delta") or {}).get("content", "")
                        if chunk:
                            yield chunk
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"流式超时: {exc}", self.provider, self.model) from exc
        except httpx.HTTPError as exc:
            raise LLMConnectionError(f"连接失败: {exc}", self.provider, self.model) from exc

    def health_check(self) -> bool:
        if not self.base_url:
            return False
        try:
            resp = self._client.get(f"{self.base_url}/models", headers=self._headers(), timeout=5)
            return resp.status_code == 200
        except (httpx.HTTPError, LLMAuthError):
            return False

    def close(self) -> None:
        self._client.close()
