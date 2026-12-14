"""Context Assembly：把检索命中组装为带来源编号的上下文（含长度预算）。"""
from __future__ import annotations

from typing import List, Tuple

from vectorstore.base import SearchHit


def assemble_context(hits: List[SearchHit], max_chars: int = 6000,
                     snippet_chars: int = 0) -> Tuple[str, List[SearchHit]]:
    """组装上下文。

    返回 (context 文本, 实际使用的命中列表)。
    每条格式：[编号] (来源: 文档名) 内容；超出预算即停止。
    """
    parts: List[str] = []
    used: List[SearchHit] = []
    total = 0
    for i, hit in enumerate(hits, start=1):
        doc_name = hit.metadata.get("document_name") or hit.metadata.get("file_name") or "未知文档"
        content = hit.content
        if snippet_chars and len(content) > snippet_chars:
            content = content[:snippet_chars] + "…"
        block = f"[{i}] (来源: {doc_name})\n{content}"
        if total + len(block) > max_chars and used:
            break
        parts.append(block)
        used.append(hit)
        total += len(block)
    return "\n\n".join(parts), used


def build_citations(hits: List[SearchHit], snippet_chars: int = 200) -> List[dict]:
    """构造引用来源列表。"""
    citations = []
    for i, hit in enumerate(hits, start=1):
        citations.append({
            "index": i,
            "chunkId": hit.id,
            "documentId": hit.metadata.get("document_id"),
            "documentName": hit.metadata.get("document_name") or hit.metadata.get("file_name") or "",
            "chunkIndex": hit.metadata.get("chunk_index"),
            "score": round(float(hit.score), 6),
            "vectorScore": hit.metadata.get("vector_score"),
            "snippet": hit.content[:snippet_chars],
        })
    return citations
