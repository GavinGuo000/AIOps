"""Reranker 测试：none / llm（fake）/ cross_encoder（MockTransport）。"""
from __future__ import annotations

import httpx
import pytest

from reranker.base import RerankCandidate, RerankError
from reranker.cross_encoder import CrossEncoderReranker
from reranker.factory import create_reranker
from reranker.llm import LLMReranker
from reranker.none import NoneReranker
from tests.conftest import ScriptedLLM


def _cands():
    return [
        RerankCandidate(id="a", content="无关内容", score=0.9),
        RerankCandidate(id="b", content="销售额相关", score=0.1),
    ]


def test_none_reranker_keeps_order():
    out = NoneReranker().rerank("q", _cands(), top_n=1)
    assert [c.id for c in out] == ["a"]


def test_llm_reranker_scores():
    llm = ScriptedLLM(responses=["0.2", "0.95"])
    out = LLMReranker(llm).rerank("销售额", _cands())
    assert [c.id for c in out] == ["b", "a"]
    assert out[0].score == pytest.approx(0.95)


def test_llm_reranker_fallback_on_bad_score():
    llm = ScriptedLLM(responses=["无法判断", "0.8"])
    out = LLMReranker(llm).rerank("q", _cands())
    # 第一条打分失败保留原分 0.9，仍排第一
    assert out[0].id == "a" and out[0].score == 0.9


def test_cross_encoder_remote():
    def handler(request):
        assert request.url.path == "/rerank"
        return httpx.Response(200, json={"results": [
            {"index": 1, "relevance_score": 0.9},
            {"index": 0, "relevance_score": 0.1},
        ]})

    reranker = CrossEncoderReranker(base_url="http://rerank:8080",
                                    client=httpx.Client(transport=httpx.MockTransport(handler)))
    out = reranker.rerank("q", _cands(), top_n=2)
    assert [c.id for c in out] == ["b", "a"]


def test_cross_encoder_requires_config():
    with pytest.raises(RerankError):
        CrossEncoderReranker(base_url="").rerank("q", _cands())


def test_factory():
    assert create_reranker("none").provider == "none"
    assert create_reranker("llm", llm=ScriptedLLM()).provider == "llm"
    with pytest.raises(RerankError):
        create_reranker("llm")  # 缺 llm 实例
    with pytest.raises(RerankError):
        create_reranker("unknown")
