"""LLM 统一接口测试：ollama / openai_compatible（httpx MockTransport，无外部服务）。"""
from __future__ import annotations

import json

import httpx
import pytest

from llm.base import ChatMessage, LLMAuthError, LLMConnectionError, LLMResponseError, estimate_tokens
from llm.factory import create_llm, list_providers
from llm.ollama import OllamaLLM
from llm.openai_compatible import OpenAICompatibleLLM


def _msgs():
    return [ChatMessage(role="user", content="你好")]


def test_ollama_chat_tokens_and_latency():
    def handler(request):
        assert request.url.path == "/api/chat"
        body = json.loads(request.content)
        assert body["model"] == "qwen2.5:7b" and body["stream"] is False
        return httpx.Response(200, json={
            "message": {"role": "assistant", "content": "你好！"},
            "prompt_eval_count": 3, "eval_count": 4, "done_reason": "stop",
        })

    llm = OllamaLLM(base_url="http://ollama:11434",
                    client=httpx.Client(transport=httpx.MockTransport(handler)))
    result = llm.chat(_msgs())
    assert result.content == "你好！"
    assert result.prompt_tokens == 3 and result.completion_tokens == 4
    assert result.total_tokens == 7 and result.latency_ms >= 0


def test_ollama_stream():
    def handler(request):
        lines = [json.dumps({"message": {"content": "你"}, "done": False}),
                 json.dumps({"message": {"content": "好"}, "done": True})]
        return httpx.Response(200, text="\n".join(lines))

    llm = OllamaLLM(client=httpx.Client(transport=httpx.MockTransport(handler)))
    assert "".join(llm.stream(_msgs())) == "你好"


def test_ollama_error_response():
    llm = OllamaLLM(client=httpx.Client(transport=httpx.MockTransport(
        lambda r: httpx.Response(500, text="boom"))))
    with pytest.raises(LLMResponseError):
        llm.chat(_msgs())


def test_ollama_connection_error():
    def handler(request):
        raise httpx.ConnectError("refused", request=request)

    llm = OllamaLLM(client=httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(LLMConnectionError):
        llm.chat(_msgs())
    assert llm.health_check() is False


def test_openai_compatible_chat_usage():
    def handler(request):
        assert request.url.path == "/chat/completions"
        assert request.headers["Authorization"] == "Bearer test-key"
        return httpx.Response(200, json={
            "model": "gpt-x", "choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 2, "completion_tokens": 3},
        })

    llm = OpenAICompatibleLLM(model="gpt-x", base_url="http://api:8000/v1",
                              api_key="test-key",
                              client=httpx.Client(transport=httpx.MockTransport(handler)))
    result = llm.chat(_msgs())
    assert result.content == "ok" and result.total_tokens == 5


def test_openai_compatible_missing_key():
    llm = OpenAICompatibleLLM(model="m", base_url="http://api:8000/v1", api_key="",
                              client=httpx.Client(transport=httpx.MockTransport(
                                  lambda r: httpx.Response(200, json={}))))
    with pytest.raises(LLMAuthError):
        llm.chat(_msgs())


def test_openai_compatible_stream_sse():
    def handler(request):
        text = ('data: {"choices":[{"delta":{"content":"A"}}]}\n'
                'data: {"choices":[{"delta":{"content":"B"}}]}\n'
                'data: [DONE]\n')
        return httpx.Response(200, text=text)

    llm = OpenAICompatibleLLM(model="m", base_url="http://api:8000/v1", api_key="k",
                              client=httpx.Client(transport=httpx.MockTransport(handler)))
    assert "".join(llm.stream(_msgs())) == "AB"


def test_factory_and_providers():
    assert "ollama" in list_providers() and "openai_compatible" in list_providers()
    llm = create_llm(provider="ollama", model="x")
    assert llm.provider == "ollama"
    with pytest.raises(Exception):
        create_llm(provider="not_exist")


def test_estimate_tokens():
    assert estimate_tokens("") == 0
    assert estimate_tokens("中文四个") == 4
    assert estimate_tokens("abcd" * 4) >= 4
