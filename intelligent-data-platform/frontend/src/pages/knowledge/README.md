# 知识库页面（pages/knowledge）

## 职责
向量知识库与文档的全生命周期管理：知识库 CRUD（Embedding 配置、切片默认参数）、
文档上传、后台索引状态跟踪、切片查看、重建索引与删除。

## 页面清单
| 文件 | 路由 | 说明 |
| --- | --- | --- |
| `bases.tsx` | /knowledge/bases | 知识库 CRUD；编码 `^[a-z0-9_]+$`（2-64，创建后不可改）；chunk_size 50-4000、chunk_overlap 0-1000；status active/disabled；可跳转文档页（带 ?kb_id=） |
| `documents.tsx` | /knowledge/documents | 文档列表（kb_id/status 过滤）、multipart 上传（PDF/DOCX/TXT/MD ≤50MB）、非终态文档每 3s 轮询状态自动刷新、切片分页抽屉、重建索引、删除 |

## 使用 API（src/api/knowledge.ts，响应 snake_case）
`listKnowledgeBases/getKnowledgeBase/createKnowledgeBase/updateKnowledgeBase/deleteKnowledgeBase`、
`uploadDocument/listDocuments/getDocument/listDocumentChunks/reindexDocument/deleteDocument/documentStatus`；
知识库页另用 `aiApi.listEmbeddingConfigs({page:1,size:100})` 填充 Embedding 下拉。

## 权限码（与 05_seed.sql 一致）
`ai:knowledge:list|create|edit|delete`、`ai:document:list|upload|delete`。

## 偏差
- 种子数据无独立"重建索引"权限码，重建按钮复用 `ai:document:upload`。
- 文档状态机为 UPLOADED→PARSING→CHUNKING→EMBEDDING→INDEXED/FAILED（ai-api 实际值，
  与 types/ai.ts 旧接口 DocumentIndexStatus 的 PENDING 命名不同，新页面以后端为准）。
