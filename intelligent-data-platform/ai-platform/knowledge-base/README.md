# knowledge-base — 文档解析 / 切片 / 索引

目录名含连字符，通过 `compat.load_hyphen_package("knowledge-base", "knowledge_base")` 导入。

- `parsers.py`：PDF（pypdf 逐页）/ DOCX（python-docx 段落+表格）/ TXT（utf-8/gb18030）/
  Markdown（去链接/图片/HTML 噪声）；`ParserRegistry` 按扩展名分发。
- `chunker.py`：`SlidingWindowChunker` 重叠滑动窗口（字符级），优先句子边界截断，
  token 数估算；参数校验 0 <= overlap < chunk_size。
- `indexer.py`：`DocumentIndexer` 流水线 解析→切片→Embedding→入库→状态机
  （UPLOADED→PARSING→CHUNKING→EMBEDDING→INDEXED / FAILED）。
  入库通过 `IndexHooks.persist` 回调由服务层完成（写 ai_document_chunk + 向量存储），
  索引器不绑定存储实现；失败置 FAILED 并记录错误，不中断后台任务。

测试：`tests/test_parsers_chunker.py`（含最小 PDF 夹具、DOCX 动态生成）。
