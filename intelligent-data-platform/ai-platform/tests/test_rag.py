"""RAG 流水线测试（fake LLM/embedding + 内存向量库，无外部服务）。"""
from __future__ import annotations

import pytest

from rag.context import assemble_context, build_citations
from rag.fusion import rrf_fusion
from rag.pipeline import RAGPipeline, RAGRequest
from reranker.none import NoneReranker
from tests.conftest import KeywordEmbedder, ScriptedLLM
from vectorstore.base import SearchHit


@pytest.fixture
def pipeline(memory_store):
    return RAGPipeline(ScriptedLLM(responses=["答案：商品A [1]"]),
                       KeywordEmbedder(), memory_store, NoneReranker())


def test_full_pipeline_answer_citations_timings(pipeline):
    resp = pipeline.query(RAGRequest(collection="1", question="销售额最高的商品?", top_k=1))
    assert resp.answer == "答案：商品A [1]"
    assert resp.citations and resp.citations[0]["documentName"] == "订单说明.md"
    assert resp.citations[0]["chunkId"] == "11"
    for stage in ("rewrite_ms", "embedding_ms", "vector_search_ms", "keyword_search_ms",
                  "fusion_ms", "rerank_ms", "context_ms", "prompt_ms", "llm_ms", "total_ms"):
        assert stage in resp.timings
    assert resp.total_tokens == 12


def test_multi_turn_rewrite(memory_store):
    pipe = RAGPipeline(ScriptedLLM(responses=["改写后的问题", "答案：商品A [1]"]),
                       KeywordEmbedder(), memory_store, NoneReranker())
    resp = pipe.query(RAGRequest(
        collection="1", question="它呢?", top_k=1,
        history=[{"role": "user", "content": "销售额最高的商品"},
                 {"role": "assistant", "content": "商品A"}]))
    # 第一次 LLM 调用是改写，返回"改写后的问题"
    assert resp.rewritten_query == "改写后的问题"


def test_document_filter(pipeline):
    resp = pipeline.query(RAGRequest(collection="1", question="销售额", top_k=5,
                                     document_ids=[2], rewrite=False))
    assert resp.hits and all(h.metadata["document_id"] == 2 for h in resp.hits)


def test_score_threshold(pipeline):
    resp = pipeline.query(RAGRequest(collection="1", question="注册流程", top_k=5,
                                     score_threshold=0.9, rewrite=False, rerank=False))
    # 注册流程向量与问题一致，相似度 1.0 通过；销售额文档 0.0 被过滤
    assert all(h.id == "12" for h in resp.hits)


def test_empty_retrieval_no_hallucination(memory_store):
    llm = ScriptedLLM(responses=["知识库中未找到相关信息"])
    pipe = RAGPipeline(llm, KeywordEmbedder(), memory_store, NoneReranker())
    resp = pipe.query(RAGRequest(collection="999", question="不存在", rewrite=False))
    assert resp.citations == []
    assert "未检索到相关内容" in llm.calls[-1][-1]["content"]


def test_rrf_fusion_dedup():
    v = [SearchHit(id="a", score=0.9, content="A"), SearchHit(id="b", score=0.8, content="B")]
    k = [SearchHit(id="b", score=0.0, content="B"), SearchHit(id="c", score=0.0, content="C")]
    fused = rrf_fusion(v, k)
    ids = [h.id for h in fused]
    assert len(ids) == 3 and ids[0] == "b"  # b 在两路都命中，融合分最高
    assert fused[0].metadata["vector_score"] == 0.8


def test_context_budget():
    hits = [SearchHit(id=str(i), score=1.0, content="字" * 100,
                      metadata={"document_name": f"doc{i}"}) for i in range(10)]
    context, used = assemble_context(hits, max_chars=350)
    assert len(used) < 10 and len(context) <= 400
    citations = build_citations(used)
    assert citations[0]["index"] == 1 and len(citations[0]["snippet"]) <= 200
