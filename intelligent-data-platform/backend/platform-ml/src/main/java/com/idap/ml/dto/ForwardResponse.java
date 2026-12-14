package com.idap.ml.dto;

/**
 * 上游转发响应（原样透传状态码/Content-Type/字节体）。
 *
 * @param status      HTTP 状态码
 * @param contentType 响应 Content-Type（可能为 null）
 * @param body        原始响应字节
 */
public record ForwardResponse(int status, String contentType, byte[] body) {
}
