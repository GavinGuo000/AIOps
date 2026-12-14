"""Embedding 测试：local 确定性/维度/批量 + ollama/openai（MockTransport）+ 版本管理。"""
from __future__ import annotations

import json

import httpx
import pytest

from embedding.base import EmbeddingDimensionError, validate_dim
from embedding.factory import create_embedder, registered_versions
from embedding.local import LocalHashingEmbedder
from embedding.ollama import OllamaEmbedder
from embedding.openai_compatible import OpenAICompatibleEmbedder


def test_local_deterministic_and_normalized():
    emb = LocalHashingEmbedder(dim=16)
    v1 = emb.embed_text("订单销售额分析")
    v2 = emb.embed_text("订单销售额分析")
    assert v1 == v2 and len(v1) == 16
    assert abs(sum(x * x for x in v1) - 1.0) < 1e-9
    assert emb.embed_text("完全不同的文本") != v1


def test_local_batch_and_dim_validation():
    emb = LocalHashingEmbedder(dim=8, batch_size=2)
    vectors = emb.embed_batch(["a", "b", "c", "d", "e"])
    assert len(vectors) == 5 and all(len(v) == 8 for v in vectors)
    with pytest.raises(EmbeddingDimensionError):
        validate_dim([[1.0] * 7], 8)
    assert emb.validate_vector([0.0] * 8) is True
    assert emb.validate_vector([0.0] * 7) is False


def test_local_empty_text():
    emb = LocalHashingEmbedder(dim=8)
    assert emb.embed_batch([]) == []
    assert any(emb.embed_text(""))  # 空文本也有稳定非零向量


def test_ollama_embedder():
    def handler(request):
        assert request.url.path == "/api/embeddings"
        return httpx.Response(200, json={"embedding": [0.1, 0.2, 0.3, 0.4]})

    emb = OllamaEmbedder(dim=4, client=httpx.Client(transport=httpx.MockTransport(handler)))
    info = emb.embed_with_info(["文本一", "文本二"])
    assert len(info.vectors) == 2 and info.dim == 4
    assert info.version == "v1" and info.provider == "ollama"


def test_ollama_dim_mismatch():
    emb = OllamaEmbedder(dim=8, client=httpx.Client(transport=httpx.MockTransport(
        lambda r: httpx.Response(200, json={"embedding": [0.1, 0.2]}))))
    with pytest.raises(EmbeddingDimensionError):
        emb.embed_text("x")


def test_openai_embedder_order():
    def handler(request):
        body = json.loads(request.content)
        assert body["input"] == ["a", "b"]
        # 故意乱序返回，验证按 index 排序
        return httpx.Response(200, json={"data": [
            {"index": 1, "embedding": [0.0, 1.0]},
            {"index": 0, "embedding": [1.0, 0.0]},
        ]})

    emb = OpenAICompatibleEmbedder(model="m", base_url="http://api:8000/v1",
                                   api_key="k", dim=2,
                                   client=httpx.Client(transport=httpx.MockTransport(handler)))
    vectors = emb.embed_batch(["a", "b"])
    assert vectors[0][0] > vectors[0][1] and vectors[1][1] > vectors[1][0]


def test_factory_version_registry():
    emb = create_embedder(provider="local", dim=32, version="v2")
    assert emb.dim == 32 and emb.version == "v2"
    versions = registered_versions()
    assert any(v["provider"] == "local" and v["version"] == "v2" for v in versions)
