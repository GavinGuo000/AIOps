"""本地 Embedding 实现：特征哈希（hashing trick）+ L2 归一化。

定位：无外部服务/GPU 时的开发与测试降级方案。
算法为确定性真实算法（unigram+bigram 特征哈希），不是随机假向量；
但不具备语义相似度能力，生产环境应使用 ollama / openai_compatible。
"""
from __future__ import annotations

import hashlib
import math
import re
from typing import List, Optional

from .base import BaseEmbedder, l2_normalize

_TOKEN_RE = re.compile(r"[\u4e00-\u9fff]|[A-Za-z0-9_]+")


def _tokenize(text: str) -> List[str]:
    """中文按字、英文数字按词切分。"""
    return _TOKEN_RE.findall(text.lower())


def _hash_index(feature: str, dim: int) -> int:
    """稳定哈希（md5 前 8 字节）映射到 [0, dim)。"""
    digest = hashlib.md5(feature.encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big") % dim


def _hash_sign(feature: str) -> float:
    """符号哈希：降低哈希碰撞带来的偏差。"""
    digest = hashlib.md5(("sign:" + feature).encode("utf-8")).digest()
    return 1.0 if digest[0] % 2 == 0 else -1.0


class LocalHashingEmbedder(BaseEmbedder):
    """本地特征哈希 Embedding（确定性、可离线、无 GPU）。"""

    provider = "local"

    def __init__(self, model: str = "hashing-v1", dim: int = 768,
                 version: str = "v1", batch_size: int = 64,
                 timeout_seconds: int = 60, ngram: int = 2, **kwargs):
        super().__init__(model=model, dim=dim, version=version,
                         batch_size=batch_size, timeout_seconds=timeout_seconds)
        self.ngram = max(1, ngram)

    def _embed_batch_raw(self, texts: List[str]) -> List[List[float]]:
        return [self._embed_one(t) for t in texts]

    def _embed_one(self, text: str) -> List[float]:
        vec = [0.0] * self.dim
        tokens = _tokenize(text)
        features: List[str] = []
        # unigram + 相邻 bigram（保留局部词序信息）
        for n in range(1, self.ngram + 1):
            for i in range(len(tokens) - n + 1):
                features.append("|".join(tokens[i:i + n]))
        for feat in features:
            idx = _hash_index(feat, self.dim)
            vec[idx] += _hash_sign(feat)
        if not any(vec):
            # 空文本：给出稳定的非零占位方向（避免全零向量无法余弦计算）
            vec[_hash_index("__empty__", self.dim)] = 1.0
        return l2_normalize(vec)

    def health_check(self) -> bool:
        # 本地实现始终可用
        return True
