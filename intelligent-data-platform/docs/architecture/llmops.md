# IDAP LLMOps 架构（llmops）

依据规范第六/十三章与契约 §10；代码位于 `ai-platform/`（能力库）、
`services/ai-api/`，编排见 `compose.ai.yml`（ollama/milvus 为可选 profile）。

## 1. 组件与数据流

```
                       ┌──────────────────────────────────────────────┐
 用户/前端 ──/api/v1──▶ │ ai-api :8001（FastAPI，JWT 校验，R 响应）      │
                       │  models / embedding / knowledge-bases /      │
                       │  documents / rag / agents / ask-data / chat  │
                       └──┬───────────┬───────────┬───────────┬───────┘
                          │           │           │           │
              ┌───────────▼──┐  ┌──────▼─────┐  ┌──▼────────┐ ┌▼─────────────┐
              │ LLM 统一接口  │  │ 向量存储    │  │ Embedding │ │ Doris 只读    │
              │ llm/base.py  │  │ vectorstore│  │ 单条/批量  │ │ 问数执行      │
              │ ollama       │  │ pgvector   │  │ 维度校验   │ │ idap_reader  │
              │ openai_      │  │ （默认）    │  │ 版本管理   │ │ (9030)       │
              │ compatible   │  │ milvus     │  └───────────┘ └──────────────┘
              └──────────────┘  │ (profile)  │
                                └────────────┘
 RAG 链路：文档(PDF/DOCX/TXT/MD) → 解析 → 切片 → Embedding → 向量入库
   查询：Query Rewrite → 向量检索 + 关键词检索 → 混合 → Rerank → Context
        → Prompt → LLM → 答案 + 引用来源 + 耗时（ai_execution_log）

 智能问数（规范 13.4）：问题 → Doris 元数据 → LLM 生成 SQL → sqlglot AST
   只读校验 + 表/字段权限 + LIMIT + 超时 → idap_reader 执行 → 脱敏
   → LLM 分析 → 表格 + ECharts option

 LangGraph Agent（规范 6.6）：Data / SQL / Knowledge / Report 四 Agent
   State/Node/Edge/Tool 白名单/Checkpoint(MemorySaver)/ErrorHandler
   /执行日志/人工确认节点
```

## 2. 关键约定

- **供应商可插拔**：`LLM_PROVIDER=ollama|openai_compatible`，密钥仅环境变量
  （OPENAI_COMPATIBLE_API_KEY 等，契约 §4）；无 GPU 不依赖 vLLM。
- **向量存储统一接口**：`ai-platform/vectorstore/base.py`（create/insert/delete/
  search/filter），pgvector 默认（复用 infra postgres），Milvus profile 可选；
  业务代码不绑定实现。
- **可观测**：Langfuse 可选，未配置降级本地 `ai_execution_log`；
  Prometheus 指标 `ai_api_requests_total` / `ai_api_request_duration_seconds`
  （Grafana“AI 调用”面板）；traceId 全链路透传。
- **数据边界**：`ai_*` 11 张表仅 ai-api 读写；Java ai 模块只代理（契约 §7）。

## 3. 部署形态

| 场景 | 配置 |
| --- | --- |
| 开发默认 | pgvector + LLM_PROVIDER=openai_compatible（外部 API） |
| 本地全栈 | `--profile ollama`（qwen2.5:7b + nomic-embed-text） |
| 大规模向量 | `--profile milvus` + `.env VECTOR_STORE=milvus` |
| 生产 | 外部 LLM 网关 + Milvus 集群 + Secrets 注入，禁用默认密钥 |

## 4. 验证

- `tests/e2e/steps/09-ai-ask-data.sh`（问数安全链与 ADS 表命中）
- `tests/e2e/steps/10-rag-answer.sh`（知识库→索引→RAG 引用回答）
- 健康：`bash scripts/health/check-all.sh`；日志归档 90 天（scripts/migration）。
