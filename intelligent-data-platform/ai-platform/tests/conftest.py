"""pytest 共享夹具：sys.path 设置 + fake LLM/Embedding/Doris。"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from embedding.base import BaseEmbedder  # noqa: E402
from llm.base import BaseLLM, ChatResult  # noqa: E402
from vectorstore.base import VectorItem  # noqa: E402
from vectorstore.memory import InMemoryVectorStore  # noqa: E402


class ScriptedLLM(BaseLLM):
    """按脚本顺序返回响应的 fake LLM（记录调用）。"""

    provider = "fake"

    def __init__(self, responses=None, model="fake-model"):
        super().__init__(model=model)
        self.responses = list(responses or [])
        self.calls = []
        self.default = "默认回答"

    def chat(self, messages, temperature=None, max_tokens=None):
        self.calls.append([m.to_dict() for m in messages])
        content = self.responses.pop(0) if self.responses else self.default
        return ChatResult(content=content, model=self.model, provider=self.provider,
                          prompt_tokens=5, completion_tokens=7, total_tokens=12,
                          latency_ms=1)

    def stream(self, messages, temperature=None, max_tokens=None):
        yield self.responses.pop(0) if self.responses else self.default

    def health_check(self):
        return True


class KeywordEmbedder(BaseEmbedder):
    """按关键词映射向量的 fake Embedding（dim=4）。"""

    provider = "fake"

    def __init__(self, dim=4):
        super().__init__(model="fake-emb", dim=dim)

    def _embed_batch_raw(self, texts):
        out = []
        for t in texts:
            if "销售额" in t or "sales" in t.lower():
                out.append([1.0] + [0.0] * (self.dim - 1))
            else:
                out.append([0.0, 1.0] + [0.0] * (self.dim - 2))
        return out

    def health_check(self):
        return True


@pytest.fixture
def fake_llm():
    return ScriptedLLM()


@pytest.fixture
def fake_embedder():
    return KeywordEmbedder()


@pytest.fixture
def memory_store():
    store = InMemoryVectorStore(dim=4)
    store.create_collection("1", 4)
    store.insert("1", [
        VectorItem(id="11", vector=[1.0, 0, 0, 0],
                   content="商品A销售额最高，达到100万。",
                   metadata={"document_id": 1, "document_name": "订单说明.md",
                             "chunk_index": 0}),
        VectorItem(id="12", vector=[0.0, 1.0, 0, 0],
                   content="用户注册流程说明。",
                   metadata={"document_id": 2, "document_name": "用户手册.md",
                             "chunk_index": 0}),
    ])
    return store


def doris_mock_transport():
    """Doris FE HTTP API 的 MockTransport（元数据 + 查询）。"""
    import httpx
    import json

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        stmt = body.get("stmt", "")
        if stmt.startswith("SHOW TABLES"):
            data = {"column_names": ["Tables_in_ads"], "rows": [["ads_order_detail"]]}
        elif "information_schema.columns" in stmt:
            data = {"column_names": ["column_name", "data_type", "column_comment"],
                    "rows": [["product_id", "bigint", "商品id"],
                             ["amount", "decimal(18,2)", "金额"],
                             ["stat_date", "date", "统计日期"]]}
        elif stmt.startswith("SHOW DATABASES"):
            data = {"column_names": ["Database"], "rows": [["ads"]]}
        else:
            data = {"column_names": ["product_id", "total"],
                    "rows": [["2001", 1000], ["2002", 800]]}
        return httpx.Response(200, json={"msg": "success", "code": 0, "data": data})

    return httpx.MockTransport(handler)
