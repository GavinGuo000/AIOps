"""RAG 完整流水线。

Query Rewrite → Embedding → 向量检索 → 关键词检索（PG 全文）→
混合融合（RRF）→ Rerank → Context Assembly → Prompt → LLM 生成 →
答案 + 引用来源 + 各阶段耗时。

支持：Top-K、相似度阈值、文档过滤、多轮对话。
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from typing import List, Optional

from embedding.base import BaseEmbedder
from llm.base import BaseLLM, ChatMessage
from prompts.manager import PromptManager
from reranker.base import BaseReranker, RerankCandidate
from vectorstore.base import BaseVectorStore, SearchHit

from .context import assemble_context, build_citations
from .fusion import rrf_fusion

logger = logging.getLogger(__name__)


@dataclass
class RAGRequest:
    """RAG 查询请求。"""

    collection: str                       # 知识库 id（字符串）
    question: str
    top_k: int = 5
    score_threshold: Optional[float] = None   # 向量相似度阈值
    document_ids: Optional[List[int]] = None  # 文档过滤
    history: List[dict] = field(default_factory=list)  # 多轮对话 [{role, content}]
    rewrite: bool = True                  # 是否启用 Query 改写
    rerank: bool = True                   # 是否启用重排
    max_context_chars: int = 6000
    candidate_multiplier: int = 3         # 召回候选 = top_k * multiplier


@dataclass
class RAGResponse:
    """RAG 查询结果。"""

    answer: str
    rewritten_query: str
    citations: List[dict]
    hits: List[SearchHit]
    timings: dict
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    model: str = ""


class RAGPipeline:
    """标准 RAG 流水线（业务代码只依赖统一接口）。"""

    def __init__(self, llm: BaseLLM, embedder: BaseEmbedder,
                 vectorstore: BaseVectorStore, reranker: BaseReranker,
                 prompt_manager: Optional[PromptManager] = None):
        self.llm = llm
        self.embedder = embedder
        self.vectorstore = vectorstore
        self.reranker = reranker
        self.prompts = prompt_manager or PromptManager()

    def _doc_filter(self, document_ids: Optional[List[int]]) -> Optional[dict]:
        """单文档过滤下推到存储；多文档在结果侧过滤。"""
        if document_ids and len(document_ids) == 1:
            return {"document_id": int(document_ids[0])}
        return None

    def _post_filter(self, hits: List[SearchHit],
                     document_ids: Optional[List[int]]) -> List[SearchHit]:
        if not document_ids or len(document_ids) <= 1:
            return hits
        allowed = {int(d) for d in document_ids}
        return [h for h in hits if h.metadata.get("document_id") in allowed]

    def _rewrite_query(self, question: str, history: List[dict],
                       timings: dict) -> str:
        """多轮对话 Query 改写（无历史或关闭时直通）。"""
        if not history:
            timings["rewrite_ms"] = 0
            return question
        start = time.perf_counter()
        history_text = "\n".join(
            f"{m.get('role', 'user')}: {m.get('content', '')}" for m in history[-6:]
        )
        prompt = self.prompts.render("query_rewrite", history=history_text,
                                     question=question)
        try:
            result = self.llm.chat([ChatMessage(role="user", content=prompt)],
                                   temperature=0.0, max_tokens=256)
            rewritten = result.content.strip() or question
        except Exception as exc:
            # 改写失败降级为原问题，不中断流水线
            logger.warning("Query 改写失败，使用原问题: %s", exc)
            rewritten = question
        timings["rewrite_ms"] = int((time.perf_counter() - start) * 1000)
        return rewritten

    def retrieve(self, request: RAGRequest) -> tuple:
        """检索阶段（不含生成）：返回 (最终命中, 改写后查询, 各阶段耗时)。"""
        timings: dict = {}
        rewritten = (self._rewrite_query(request.question, request.history, timings)
                     if request.rewrite else request.question)
        if not request.rewrite:
            timings["rewrite_ms"] = 0

        candidate_k = max(request.top_k * request.candidate_multiplier, request.top_k)
        doc_filter = self._doc_filter(request.document_ids)

        # Embedding
        start = time.perf_counter()
        query_vector = self.embedder.embed_text(rewritten)
        timings["embedding_ms"] = int((time.perf_counter() - start) * 1000)

        # 向量检索
        start = time.perf_counter()
        vector_hits = self.vectorstore.search(
            request.collection, query_vector, top_k=candidate_k,
            filter=doc_filter, score_threshold=request.score_threshold,
        )
        vector_hits = self._post_filter(vector_hits, request.document_ids)
        timings["vector_search_ms"] = int((time.perf_counter() - start) * 1000)

        # 关键词检索（PG 全文 / Milvus like）
        start = time.perf_counter()
        try:
            keyword_hits = self.vectorstore.keyword_search(
                request.collection, rewritten, top_k=candidate_k, filter=doc_filter)
            keyword_hits = self._post_filter(keyword_hits, request.document_ids)
        except Exception as exc:
            logger.warning("关键词检索失败，降级为纯向量检索: %s", exc)
            keyword_hits = []
        timings["keyword_search_ms"] = int((time.perf_counter() - start) * 1000)

        # 混合融合
        start = time.perf_counter()
        fused = rrf_fusion(vector_hits, keyword_hits)
        timings["fusion_ms"] = int((time.perf_counter() - start) * 1000)

        # Rerank
        start = time.perf_counter()
        if request.rerank and fused:
            candidates = [
                RerankCandidate(id=h.id, content=h.content, score=h.score,
                                metadata=dict(h.metadata))
                for h in fused
            ]
            reranked = self.reranker.rerank(rewritten, candidates, top_n=request.top_k)
            final = [
                SearchHit(id=c.id, score=c.score, content=c.content, metadata=c.metadata)
                for c in reranked
            ]
        else:
            final = fused[:request.top_k]
        timings["rerank_ms"] = int((time.perf_counter() - start) * 1000)
        return final, rewritten, timings

    def query(self, request: RAGRequest) -> RAGResponse:
        """完整 RAG 查询。"""
        total_start = time.perf_counter()
        hits, rewritten, timings = self.retrieve(request)

        # Context Assembly
        start = time.perf_counter()
        context, used_hits = assemble_context(hits, max_chars=request.max_context_chars)
        timings["context_ms"] = int((time.perf_counter() - start) * 1000)

        # Prompt 构建
        start = time.perf_counter()
        if context:
            user_prompt = self.prompts.render("rag_answer", context=context,
                                              question=request.question)
        else:
            user_prompt = (
                "知识库中未检索到相关内容。请明确告知用户“知识库中未找到相关信息”，"
                f"不要编造。问题：{request.question}"
            )
        messages: List[ChatMessage] = [
            ChatMessage(role="system", content="你是企业知识库问答助手，回答使用中文。"),
        ]
        # 多轮对话历史（仅 user/assistant）
        for m in request.history[-6:]:
            if m.get("role") in ("user", "assistant") and m.get("content"):
                messages.append(ChatMessage(role=m["role"], content=m["content"]))
        messages.append(ChatMessage(role="user", content=user_prompt))
        timings["prompt_ms"] = int((time.perf_counter() - start) * 1000)

        # LLM 生成
        start = time.perf_counter()
        result = self.llm.chat(messages)
        timings["llm_ms"] = int((time.perf_counter() - start) * 1000)
        timings["total_ms"] = int((time.perf_counter() - total_start) * 1000)

        return RAGResponse(
            answer=result.content,
            rewritten_query=rewritten,
            citations=build_citations(used_hits),
            hits=used_hits,
            timings=timings,
            prompt_tokens=result.prompt_tokens,
            completion_tokens=result.completion_tokens,
            total_tokens=result.total_tokens,
            model=result.model,
        )
