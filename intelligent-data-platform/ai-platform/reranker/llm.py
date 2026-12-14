"""LLM 重排器：让 LLM 对每个候选打相关性分（0~1）。

单条打分失败时保留候选原始分数（降级不中断流水线），并记录告警日志。
"""
from __future__ import annotations

import logging
import re
from typing import List, Optional

from llm.base import BaseLLM, ChatMessage, LLMError

from .base import BaseReranker, RerankCandidate

logger = logging.getLogger(__name__)

_SCORE_RE = re.compile(r"([01](?:\.\d+)?|0?\.\d+)")

_DEFAULT_PROMPT = (
    "判断文档与问题的相关性，输出 0 到 1 之间的小数（只输出数字，不要解释）。\n"
    "问题：{question}\n文档：{document}"
)


class LLMReranker(BaseReranker):
    """基于 LLM 打分的重排器。"""

    provider = "llm"

    def __init__(self, llm: BaseLLM, prompt_template: str = _DEFAULT_PROMPT,
                 max_doc_chars: int = 1500):
        self.llm = llm
        self.prompt_template = prompt_template
        self.max_doc_chars = max_doc_chars

    def _score_one(self, query: str, candidate: RerankCandidate) -> float:
        prompt = self.prompt_template.format(
            question=query, document=candidate.content[:self.max_doc_chars])
        result = self.llm.chat([ChatMessage(role="user", content=prompt)],
                               temperature=0.0, max_tokens=16)
        match = _SCORE_RE.search(result.content.strip())
        if not match:
            raise ValueError(f"LLM 未输出合法分数: {result.content[:100]!r}")
        score = float(match.group(1))
        return max(0.0, min(1.0, score))

    def rerank(self, query: str, candidates: List[RerankCandidate],
               top_n: Optional[int] = None) -> List[RerankCandidate]:
        scored: List[RerankCandidate] = []
        for cand in candidates:
            try:
                score = self._score_one(query, cand)
            except (LLMError, ValueError) as exc:
                # 打分失败降级：保留原分数，不中断检索流水线
                logger.warning("LLM 重排打分失败，保留原分数: id=%s err=%s", cand.id, exc)
                score = cand.score
            scored.append(RerankCandidate(
                id=cand.id, content=cand.content, score=score,
                metadata=dict(cand.metadata),
            ))
        scored.sort(key=lambda c: c.score, reverse=True)
        return self._truncate(scored, top_n)
