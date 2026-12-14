package com.idap.ml.service;

import com.idap.ml.dto.ForwardResponse;

import java.util.Map;

/**
 * ML 代理服务（契约 §9：/api/v1/ml/** 透传 ml-api；inference → model-serving）。
 */
public interface MlProxyService {

    /**
     * 转发一次 ML 请求。
     *
     * @param method      HTTP 方法
     * @param subPath     /api/v1/ml/ 之后的子路径（如 datasets/1）
     * @param queryString 原始 query（可 null）
     * @param headers     待透传请求头（Authorization/X-User-Id/X-Username/Content-Type/Accept）
     * @param body        原始请求体字节
     * @return 上游原始响应；连接失败/超时返回 503 + R(50300) 包络
     */
    ForwardResponse forward(String method, String subPath, String queryString,
                            Map<String, String> headers, byte[] body);
}
