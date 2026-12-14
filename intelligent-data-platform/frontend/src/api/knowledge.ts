/**
 * 知识库域 API（契约 §9：/ai/knowledge-bases**、/ai/documents**，Java 代理透传 ai-api）
 * 响应 snake_case；文档上传为 multipart（file/kb_id/chunk_size/chunk_overlap），后台索引。
 */
import { del, get, post, put } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type {
  AiDocumentChunkRow,
  AiDocumentRow,
  AiDocumentStatus,
  AiKnowledgeBaseCreatePayload,
  AiKnowledgeBaseRow,
  AiKnowledgeBaseUpdatePayload,
} from '@/types/ai';

/* ---------------- 知识库 ---------------- */

/** 知识库分页列表（keyword 模糊搜索名称/编码） */
export function listKnowledgeBases(params: PageParams<{ keyword?: string }>): Promise<PageResult<AiKnowledgeBaseRow>> {
  return get('/ai/knowledge-bases', params);
}

/** 知识库详情 */
export function getKnowledgeBase(id: number): Promise<AiKnowledgeBaseRow> {
  return get(`/ai/knowledge-bases/${id}`);
}

/** 创建知识库（id 即向量 collection 标识） */
export function createKnowledgeBase(payload: AiKnowledgeBaseCreatePayload): Promise<AiKnowledgeBaseRow> {
  return post('/ai/knowledge-bases', payload);
}

/** 更新知识库（含切片默认参数） */
export function updateKnowledgeBase(id: number, payload: AiKnowledgeBaseUpdatePayload): Promise<AiKnowledgeBaseRow> {
  return put(`/ai/knowledge-bases/${id}`, payload);
}

/** 删除知识库（级联逻辑删除文档/切片） */
export function deleteKnowledgeBase(id: number): Promise<void> {
  return del(`/ai/knowledge-bases/${id}`);
}

/* ---------------- 文档 ---------------- */

/** 上传文档（PDF/DOCX/TXT/MD；切片参数覆盖知识库默认；后台自动索引） */
export function uploadDocument(
  file: File,
  kbId: number,
  chunkSize?: number,
  chunkOverlap?: number,
): Promise<AiDocumentRow> {
  const form = new FormData();
  form.append('file', file);
  form.append('kb_id', String(kbId));
  if (chunkSize !== undefined) form.append('chunk_size', String(chunkSize));
  if (chunkOverlap !== undefined) form.append('chunk_overlap', String(chunkOverlap));
  return post('/ai/documents/upload', form);
}

/** 文档分页列表（kb_id/status 过滤） */
export function listDocuments(params: PageParams<{ kb_id?: number; status?: string }>): Promise<PageResult<AiDocumentRow>> {
  return get('/ai/documents', params);
}

/** 文档详情 */
export function getDocument(id: number): Promise<AiDocumentRow> {
  return get(`/ai/documents/${id}`);
}

/** 文档切片分页（不含向量） */
export function listDocumentChunks(id: number, params: { page?: number; size?: number }): Promise<PageResult<AiDocumentChunkRow>> {
  return get(`/ai/documents/${id}/chunks`, params);
}

/** 重建索引（后台执行） */
export function reindexDocument(id: number): Promise<AiDocumentRow> {
  return post(`/ai/documents/${id}/reindex`);
}

/** 删除文档（级联切片/向量） */
export function deleteDocument(id: number): Promise<void> {
  return del(`/ai/documents/${id}`);
}

/** 索引状态查询（轮询用） */
export function documentStatus(id: number): Promise<AiDocumentStatus> {
  return get(`/ai/documents/${id}/status`);
}