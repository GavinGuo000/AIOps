"""RAG 查询服务：知识库校验 → 流水线装配 → 查询 → 审计。"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.response import BizError, CODE_BAD_REQUEST
from app.models.ai import AiKnowledgeBase
from app.schemas.rag import RagQueryRequest
from app.services import assembly
from app.services.common import get_or_404


def query(db: Session, req: RagQueryRequest, user_id: str) -> dict:
    """完整 RAG 查询（改写/混合检索/重排/生成/引用来源）。"""
    from rag.pipeline import RAGRequest

    kb = get_or_404(db, AiKnowledgeBase, req.kb_id, "知识库")
    if kb.status != "active":
        raise BizError(CODE_BAD_REQUEST, "知识库已停用，禁止查询")
    pipeline = assembly.get_rag_pipeline(
        db, req.model_config_id,
        req.embedding_config_id if req.embedding_config_id is not None
        else kb.embedding_config_id)
    rag_request = RAGRequest(
        collection=str(kb.id), question=req.question, top_k=req.top_k,
        score_threshold=req.score_threshold, document_ids=req.document_ids,
        history=[m.model_dump() for m in req.history],
        rewrite=req.rewrite, rerank=req.rerank,
        max_context_chars=req.max_context_chars)
    try:
        resp = pipeline.query(rag_request)
    except Exception as exc:
        assembly.record_execution(
            scene="rag", user_id=user_id, input_text=req.question,
            status="FAILED", error_msg=f"{type(exc).__name__}: {exc}",
            extra={"kb_id": kb.id})
        raise
    assembly.record_execution(
        scene="rag", user_id=user_id, model_name=resp.model,
        input_text=req.question, output_text=resp.answer,
        prompt_tokens=resp.prompt_tokens, completion_tokens=resp.completion_tokens,
        total_tokens=resp.total_tokens,
        latency_ms=resp.timings.get("total_ms", 0),
        extra={"kb_id": kb.id, "rewritten_query": resp.rewritten_query,
               "citations": resp.citations, "timings": resp.timings})
    return {
        "answer": resp.answer,
        "rewritten_query": resp.rewritten_query,
        "citations": resp.citations,
        "hits": [{"id": h.id, "score": h.score, "content": h.content,
                  "metadata": h.metadata} for h in resp.hits],
        "timings": resp.timings,
        "prompt_tokens": resp.prompt_tokens,
        "completion_tokens": resp.completion_tokens,
        "total_tokens": resp.total_tokens,
        "model": resp.model,
    }