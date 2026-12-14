package com.idap.ai.service;

import com.idap.ai.dto.ForwardResponse;

import java.util.Map;

/**
 * AI 代理服务（契约 §9：/api/v1/ai/** 透传 ai-api）。
 */
public interface AiProxyService {

    /**
     * 转发一次 AI 请求。
     *
     * @param method      HTTP 方法
     * @param subPath     /api/v1/ai/ 之后的子路径
     * @param queryString 原始 query（可 null）
     * @param headers     待透传请求头
     * @param body        原始请求体字节
     * @return 上游原始响应；连接失败/超时返回 503 + R(50300)
     */
    ForwardResponse forward(String method, String subPath, String queryString,
                            Map<String, String> headers, byte[] body);
}
