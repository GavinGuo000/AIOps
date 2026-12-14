"""知识库检索工具：复用 RAG 检索阶段（向量+关键词+融合+重排）。"""
from __future__ import annotations

from typing import List, Optional

from rag.pipeline import RAGPipeline, RAGRequest

from .registry import ToolSpec


def make_knowledge_search_tool(pipeline: RAGPipeline) -> ToolSpec:
    """知识库检索工具。"""

    def knowledge_search(question: str, kb_id: str, top_k: int = 5,
                         document_ids: Optional[List[int]] = None,
                         score_threshold: Optional[float] = None) -> dict:
        request = RAGRequest(
            collection=str(kb_id), question=question, top_k=top_k,
            document_ids=document_ids, score_threshold=score_threshold,
            rewrite=False,
        )
        hits, rewritten, timings = pipeline.retrieve(request)
        return {
            "question": question, "rewritten_query": rewritten,
            "hits": [
                {"chunk_id": h.id, "score": h.score, "content": h.content,
                 "document_id": h.metadata.get("document_id"),
                 "document_name": h.metadata.get("document_name", "")}
                for h in hits
            ],
            "timings": timings,
        }

    return ToolSpec(
        name="knowledge_search",
        description="知识库混合检索（向量+关键词+RRF 融合+重排）",
        func=knowledge_search,
        permission_code="ai:rag:query",
        risk_level="low",
    )
