# reranker — 重排器（可选）

- `none.py`：直通，保留融合检索排序（默认）。
- `llm.py`：LLM 逐候选打分（0~1），单条失败保留原分降级。
- `cross_encoder.py`：远程 cross-encoder rerank API（Jina/Cohere/TEI 兼容 /rerank），
  无 GPU 环境不在本地加载模型。
- `factory.py`：`create_reranker(provider, llm=...)`。

## 配置

`RERANKER_PROVIDER`（none|llm|cross_encoder）、`RERANKER_BASE_URL`、
`RERANKER_MODEL`、`RERANKER_API_KEY`。

测试：`tests/test_reranker.py`。
