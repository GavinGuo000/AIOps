# vectorstore — 向量存储统一接口

`base.py` 定义 `BaseVectorStore`：create_collection / drop_collection / list_collections /
insert / delete / search / keyword_search / count。业务代码不得绑定具体实现。

- `pgvector.py`（默认）：复用 `ai_document_chunk` 表（ai 域仅 11 张表，不另建向量表）。
  collection = 知识库 id（kb_id 逻辑分区）；余弦距离 `<=>`，相似度 = 1 - 距离；
  关键词检索 = PG 全文（simple）+ ILIKE 回退（中文分词需 zhparser，未安装时回退保证召回）；
  删除为逻辑删除（deleted=1）。
- `milvus.py`：pymilvus 2.4.0，真实 Collection（id/vector/content/metadata JSON），
  COSINE 度量，元数据过滤走 `metadata["key"]` 表达式。
- `memory.py`：进程内实现（测试/开发降级）。
- `factory.py`：`create_vectorstore(provider, engine=...)`，`VECTOR_STORE` 环境变量切换。

## 过滤语义

`filter={"document_id": 3}`：pgvector 映射实体列；其余键走 metadata JSONB 包含匹配；
milvus 映射 JSON 字段表达式。score 统一为相似度（越大越相似）。

测试：`tests/test_vectorstore.py`。
