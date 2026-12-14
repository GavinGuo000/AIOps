# ai-platform（LLMOps 算法库）

IDAP 平台 LLMOps 域 Python 库，被 `services/ai-api` 引用。业务代码只依赖统一接口，
不绑定具体供应商/存储实现（工程契约 §10）。

## 模块职责

| 目录 | 职责 |
| --- | --- |
| `llm/` | LLM 统一接口（chat/stream/token 统计/耗时/异常）+ ollama / openai_compatible + 工厂 |
| `embedding/` | Embedding 统一接口 + ollama / openai_compatible / local（特征哈希降级）+ 维度校验/版本管理 |
| `reranker/` | 重排器：none / llm / cross_encoder（远程 rerank API） |
| `vectorstore/` | 向量存储统一接口 + pgvector（默认）/ milvus / memory（测试） |
| `knowledge-base/` | PDF/DOCX/TXT/Markdown 解析、重叠窗口切片、索引器（状态机） |
| `rag/` | 完整 RAG 流水线（改写→向量+关键词→RRF 融合→重排→上下文→Prompt→生成→引用+耗时） |
| `agents/` | LangGraph 四个 Agent（Data/SQL/Knowledge/Report），白名单工具+MemorySaver+人工确认 |
| `tools/` | 工具白名单注册表：Doris 只读查询/元数据、知识库检索、报告生成、ECharts |
| `ask_data/` | 智能问数：Doris 元数据→LLM 生成 SQL→sqlglot AST 校验→只读执行→脱敏→分析→ECharts |
| `prompts/` | 提示词模板管理（内置模板 + 运行时覆盖） |
| `observability.py` | 执行记录 + Langfuse 可选集成（未配置降级本地日志） |
| `compat.py` | 连字符目录包加载 / sys.path / 惰性导出工具 |

## 使用方式

目录名 `ai-platform` 含连字符，不是合法包名。服务侧把本目录加入 `sys.path` 后，
子目录作为顶层包导入：

```python
from compat import ensure_root_on_path, load_hyphen_package
ensure_root_on_path()
from llm import create_llm
from rag import RAGPipeline
kb = load_hyphen_package("knowledge-base", "knowledge_base")
```

## 配置（环境变量，密钥禁止硬编码）

- `LLM_PROVIDER` / `OLLAMA_BASE_URL` / `OLLAMA_MODEL` / `OPENAI_COMPATIBLE_BASE_URL` / `OPENAI_COMPATIBLE_API_KEY` / `OPENAI_COMPATIBLE_MODEL`
- `EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` / `EMBEDDING_DIM`（默认 768，须与向量列一致）
- `RERANKER_PROVIDER`（none|llm|cross_encoder）/ `RERANKER_BASE_URL` / `RERANKER_MODEL` / `RERANKER_API_KEY`
- `VECTOR_STORE`（pgvector|milvus）/ `MILVUS_HOST` / `MILVUS_PORT`
- `DORIS_FE_HOST` / `DORIS_HTTP_PORT` / `DORIS_READONLY_USER` / `DORIS_READONLY_PASSWORD`
- `LANGFUSE_HOST` / `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`（可选）

## 测试

```bash
cd ai-platform && python -m pytest tests -q
```

覆盖：LLM/Embedding（MockTransport）、RAG 全流水线（fake）、Agent 图执行与人工确认、
SQL 安全校验（注入/DDL/越权表/字段）、切片/解析、脱敏/ECharts、Langfuse 降级。
不依赖外部服务；无 GPU 环境不依赖 vLLM。
