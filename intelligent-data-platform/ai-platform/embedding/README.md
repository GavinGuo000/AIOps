# embedding — Embedding 统一接口

- `base.py`：`BaseEmbedder`（embed_text/embed_batch/embed_with_info/validate_vector），
  批量分批 + 逐批维度校验 + L2 归一化。
- `ollama.py` / `openai_compatible.py`：远程向量化（密钥从环境变量）。
- `local.py`：特征哈希（unigram+bigram，确定性）降级实现，开发/测试用，无语义能力。
- `factory.py`：`create_embedder` + 版本注册表（provider/model/version）。

## 配置

`EMBEDDING_PROVIDER`（ollama|openai_compatible|local）、`EMBEDDING_MODEL`、
`EMBEDDING_DIM`（默认 768，必须与 `ai_document_chunk.embedding` 维度一致）。

版本管理：更换模型/版本后必须全量重建向量（ai_embedding_config.version 追踪）。

测试：`tests/test_embedding.py`。
