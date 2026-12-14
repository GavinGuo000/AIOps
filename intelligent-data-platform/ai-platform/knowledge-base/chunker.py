"""切片器：重叠滑动窗口（字符级），优先在句子边界截断。"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import List, Optional

from llm.base import estimate_tokens

# 句子边界（中英文）
_BOUNDARY_RE = re.compile(r"[。！？!?；;\n]")


class ChunkError(Exception):
    """切片参数非法。"""


@dataclass
class Chunk:
    """切片结果。"""

    index: int
    content: str
    token_count: int = 0
    metadata: dict = field(default_factory=dict)


class SlidingWindowChunker:
    """重叠窗口切片器。

    - chunk_size：窗口字符数；
    - overlap：相邻切片重叠字符数（必须小于 chunk_size）；
    - 截断时优先回退到窗口后半段的句子边界，避免切断句子。
    """

    def __init__(self, chunk_size: int = 500, overlap: int = 50):
        if chunk_size <= 0:
            raise ChunkError("chunk_size 必须为正")
        if overlap < 0 or overlap >= chunk_size:
            raise ChunkError("overlap 必须满足 0 <= overlap < chunk_size")
        self.chunk_size = chunk_size
        self.overlap = overlap

    def split(self, text: str, metadata: Optional[dict] = None) -> List[Chunk]:
        """切片。空白文本返回空列表。"""
        text = text.strip()
        if not text:
            return []
        chunks: List[Chunk] = []
        start = 0
        n = len(text)
        base_meta = dict(metadata or {})
        while start < n:
            end = min(start + self.chunk_size, n)
            if end < n:
                # 在窗口后半段寻找最近的句子边界
                window = text[start:end]
                half = self.chunk_size // 2
                best = -1
                for match in _BOUNDARY_RE.finditer(window):
                    if match.start() >= half:
                        best = match.start()
                if best >= 0:
                    end = start + best + 1
            piece = text[start:end].strip()
            if piece:
                meta = dict(base_meta)
                meta["char_start"] = start
                meta["char_end"] = end
                chunks.append(Chunk(
                    index=len(chunks), content=piece,
                    token_count=estimate_tokens(piece), metadata=meta,
                ))
            if end >= n:
                break
            next_start = end - self.overlap
            # 保证窗口单调前进，避免死循环
            start = max(next_start, start + 1)
        return chunks
