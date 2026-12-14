# rag — 标准 RAG 流水线

`pipeline.py` `RAGPipeline.query(RAGRequest)`：

```
Query Rewrite（多轮历史补全，可关）→ Embedding → 向量检索（阈值/文档过滤）
→ 关键词检索（PG 全文，失败降级）→ RRF 混合融合 → Rerank（可关）
→ Context Assembly（长度预算）→ Prompt（rag_answer 模板）→ LLM 生成
→ 答案 + 引用来源 + 各阶段耗时（timings）
```

- `fusion.py`：RRF（k=60）融合，按 id 去重，保留向量原始分。
- `context.py`：上下文组装（来源编号）+ 引用构造（chunkId/documentId/documentName/score/snippet）。

支持：Top-K、相似度阈值、文档过滤（单文档下推存储，多文档结果侧过滤）、多轮对话。

测试：`tests/test_rag.py`（fake LLM/embedding + 内存向量库）。
