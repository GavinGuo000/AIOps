package com.idap.ai.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.ai.client.HttpForwardClient;
import com.idap.ai.dto.ForwardResponse;
import com.idap.ai.service.AiProxyService;
import com.idap.ai.util.AiPermissionResolver;
import com.idap.common.api.R;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * AI 代理实现（契约 §9/§6）。
 *
 * <p>全部 /api/v1/ai/** → AI_API_BASE_URL（ai-api 内部再编排 RAG/LLM/sqlglot 校验）。
 * 上游已是统一 R 包络，原样透传；连接失败/超时/未配置 → 503 + R(50300)。
 * 读超时 300s（RAG 检索 + LLM 生成为长耗时请求，data-engineering/services README 口径）。</p>
 */
@Slf4j
@Service
public class AiProxyServiceImpl implements AiProxyService {

    /** RAG/LLM 长请求读超时 */
    private static final Duration READ_TIMEOUT = Duration.ofSeconds(300);

    /** 透传请求头白名单（契约 §6 身份传递） */
    private static final String[] FORWARD_HEADERS = {
            "Authorization", "X-User-Id", "X-Username", "Content-Type", "Accept"};

    private final HttpForwardClient forwardClient;

    private final String aiApiBaseUrl;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public AiProxyServiceImpl(HttpForwardClient forwardClient,
                              @Value("${AI_API_BASE_URL:http://ai-api:8001}") String aiApiBaseUrl) {
        this.forwardClient = forwardClient;
        this.aiApiBaseUrl = aiApiBaseUrl == null ? "" : aiApiBaseUrl.replaceAll("/+$", "");
    }

    @Override
    public ForwardResponse forward(String method, String subPath, String queryString,
                                   Map<String, String> headers, byte[] body) {
        // 1. 权限校验（等价 @PreAuthorize，编码与 05_seed.sql 一致）
        String authority = AiPermissionResolver.requiredAuthority(subPath, method);
        if (!hasAuthority(authority)) {
            throw new BizException(ErrorCode.FORBIDDEN, "缺少权限: " + authority);
        }
        // 2. 上游配置
        if (!StringUtils.hasText(aiApiBaseUrl)) {
            return errorResponse("ai-api 未配置（AI_API_BASE_URL 为空）");
        }
        String url = aiApiBaseUrl + "/api/v1/ai/" + encodePath(subPath)
                + (StringUtils.hasText(queryString) ? "?" + queryString : "");
        // 3. 白名单请求头透传（multipart 文档上传以原始字节 + 原 Content-Type 转发）
        Map<String, String> forwarded = new LinkedHashMap<>();
        for (String name : FORWARD_HEADERS) {
            String value = headers.get(name);
            if (value != null) {
                forwarded.put(name, value);
            }
        }
        try {
            ForwardResponse response = forwardClient.forward(method, url, forwarded, body, READ_TIMEOUT);
            log.debug("AI 代理 {} {} → {}", method, url, response.status());
            return response;
        } catch (IOException e) {
            log.warn("ai-api 不可达 {} {}: {}", method, url, e.getMessage());
            return errorResponse("ai-api 未连接: " + e.getMessage());
        }
    }

    /** 当前认证主体是否持有权限编码 */
    private boolean hasAuthority(String authority) {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null) {
            return false;
        }
        for (GrantedAuthority granted : authentication.getAuthorities()) {
            if (granted.getAuthority().equals(authority)) {
                return true;
            }
        }
        return false;
    }

    /** 503 + R(50300) 包络（契约 §5，禁止假数据） */
    private ForwardResponse errorResponse(String message) {
        try {
            byte[] payload = objectMapper.writeValueAsBytes(
                    R.fail(ErrorCode.SERVICE_UNAVAILABLE, message));
            return new ForwardResponse(503, MediaType.APPLICATION_JSON_VALUE, payload);
        } catch (IOException e) {
            return new ForwardResponse(503, MediaType.APPLICATION_JSON_VALUE,
                    "{\"code\":50300,\"message\":\"service unavailable\"}".getBytes(StandardCharsets.UTF_8));
        }
    }

    /** 子路径逐段 URL 编码（保留 / 分隔符，防路径注入） */
    private String encodePath(String subPath) {
        String[] segments = subPath.split("/", -1);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < segments.length; i++) {
            if (i > 0) {
                sb.append('/');
            }
            sb.append(URLEncoder.encode(segments[i], StandardCharsets.UTF_8).replace("+", "%20"));
        }
        return sb.toString();
    }
}
