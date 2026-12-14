# AI 平台页面（pages/ai）

## 职责
LLM 模型配置、Embedding、RAG 检索问答、智能问数、多轮会话、Prompt 模板、执行日志的管理与调试界面。

## 页面清单
| 文件 | 路由 | 说明 |
| --- | --- | --- |
| `models.tsx` | /ai/models | 模型配置 CRUD、连通测试、直连对话调试 |
| `embedding.tsx` | /ai/embedding | Embedding 配置 CRUD、批量向量化与维度校验 |
| `rag.tsx` | /ai/rag | RAG 查询（改写/混合检索/重排/生成）、引用与耗时 |
| `ask-data.tsx` | /ai/ask-data | NL2SQL 问数、结果表格/ECharts/分析、问数历史 |
| `chat.tsx` | /ai/chat | 会话管理与多轮问答（Agent→RAG→直连三分支） |
| `prompts.tsx` | /ai/prompts | Prompt 模板 CRUD、内置模板列表 |
| `logs.tsx` | /ai/logs | AI 执行日志查询与详情（只读） |
| `markdown.tsx` | - | 零依赖 Markdown 渲染组件（LLM 输出展示） |

## 使用 API（src/api/ai.ts，Java 代理透传 ai-api，响应 snake_case）
`listAiModels/getAiModel/createAiModel/updateAiModel/deleteAiModel/testAiModel/chatAiModel`、
`listEmbeddingConfigs/.../embedTexts/validateVector`、`ragQuery`、`askData/askDataMetadata/askDataHistory`、
`listChatSessions/createChatSession/.../sendChatMessage/feedbackMessage`、
`listPrompts/listPromptTemplates/getPrompt/createPrompt/updatePrompt/deletePrompt`、
`listAiLogs/getAiLog`。

## 权限码（与 sql/postgres/05_seed.sql 一致）
`ai:model:list|create|edit|delete|test`、`ai:embedding:list|create|edit|delete`、`ai:rag:query|config`、
`ai:askdata:query`、`ai:chat:list|query|delete`、`ai:prompt:list|create|edit|delete`、`ai:log:list`。

## 偏差
- 依赖矩阵无 react-markdown，`markdown.tsx` 为内置最小实现（输出 React 元素，天然免疫 XSS）。
- 模型密钥只提交环境变量名 `api_key_env`，不回显真实密钥。
