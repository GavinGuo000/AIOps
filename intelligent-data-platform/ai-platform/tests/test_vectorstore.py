"""向量存储测试：统一接口契约（内存实现）+ pgvector 参数校验。"""
from __future__ import annotations

import pytest

from vectorstore.base import VectorItem, VectorStoreError, cosine_similarity
from vectorstore.factory import create_vectorstore
from vectorstore.memory import InMemoryVectorStore


def _item(id, vec, content, **meta):
    return VectorItem(id=id, vector=vec, content=content, metadata=meta)


def test_crud_and_search():
    store = InMemoryVectorStore(dim=3)
    store.create_collection("kb1", 3)
    assert "kb1" in store.list_collections()
    n = store.insert("kb1", [
        _item("1", [1, 0, 0], "销售额最高", document_id=1),
        _item("2", [0, 1, 0], "注册流程", document_id=2),
    ])
    assert n == 2 and store.count("kb1") == 2
    hits = store.search("kb1", [1, 0, 0], top_k=1)
    assert hits[0].id == "1" and hits[0].score == pytest.approx(1.0)
    # 元数据过滤
    hits = store.search("kb1", [1, 0, 0], top_k=5, filter={"document_id": 2})
    assert [h.id for h in hits] == ["2"]
    # 阈值
    assert store.search("kb1", [1, 0, 0], score_threshold=0.99, top_k=5)[0].id == "1"
    assert len(store.search("kb1", [0, 0, 1], score_threshold=0.5)) == 0
    # 删除
    assert store.delete("kb1", ids=["1"]) == 1
    assert store.delete("kb1", filter={"document_id": 2}) == 1
    assert store.count("kb1") == 0


def test_keyword_search_and_drop():
    store = InMemoryVectorStore(dim=2)
    store.create_collection("kb", 2)
    store.insert("kb", [_item("1", [1, 0], "订单销售额说明")])
    hits = store.keyword_search("kb", "销售额")
    assert len(hits) == 1
    assert store.keyword_search("kb", "不存在") == []
    store.drop_collection("kb")
    assert "kb" not in store.list_collections()


def test_dim_validation():
    store = InMemoryVectorStore(dim=3)
    with pytest.raises(VectorStoreError):
        store.create_collection("x", 5)
    store.create_collection("x", 3)
    with pytest.raises(VectorStoreError):
        store.insert("x", [_item("1", [1, 0], "bad")])
    with pytest.raises(VectorStoreError):
        store.search("x", [1, 0])
    with pytest.raises(VectorStoreError):
        store.delete("x")  # 无 ids/filter


def test_cosine_similarity():
    assert cosine_similarity([1, 0], [1, 0]) == pytest.approx(1.0)
    assert cosine_similarity([1, 0], [0, 1]) == pytest.approx(0.0)
    assert cosine_similarity([0, 0], [1, 0]) == 0.0


def test_factory_memory_and_unknown():
    store = create_vectorstore("memory", dim=4)
    assert store.provider == "memory"
    with pytest.raises(VectorStoreError):
        create_vectorstore("unknown")
    with pytest.raises(VectorStoreError):
        create_vectorstore("pgvector")  # 缺 engine


def test_pgvector_collection_validation():
    pgvector = pytest.importorskip("pgvector")
    from vectorstore.pgvector import PgVectorStore

    store = PgVectorStore(engine=None, dim=768)
    with pytest.raises(VectorStoreError):
        store.create_collection("1", 1024)  # 维度不一致
    with pytest.raises(VectorStoreError):
        store.create_collection("not_numeric", 768)  # collection 必须为知识库 id
    store.create_collection("1", 768)
    assert "1" in store._collections
