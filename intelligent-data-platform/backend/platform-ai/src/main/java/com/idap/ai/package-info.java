/**
 * 人工智能代理模块（platform-ai）。
 *
 * <p>职责：代理 ai-api（AI_API_BASE_URL，models/embedding/knowledge-bases/documents/
 * rag/agents/ask-data/chat/prompts/logs）。透传 Authorization 与 X-User-Id/X-Username；
 * ai_* 表由 ai-api 读写，本模块不直接访问。超时与熔断降级返回 50300。
 * 源码由 backend-business 域填充。
 * API 前缀：/api/v1/ai（契约 §9）。</p>
 */
package com.idap.ai;
