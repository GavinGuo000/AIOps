package com.idap.ml.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.R;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.ml.client.HttpForwardClient;
import com.idap.ml.dto.ForwardResponse;
import com.idap.ml.service.MlProxyService;
import com.idap.ml.util.MlPermissionResolver;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

/**
 * ML 代理实现（契约 §9/§6）。
 *
 * <p>路由：subPath 首段 inference → MODEL_SERVING_BASE_URL（推理日志/缓存/预测），
 * 其余（datasets/features/algorithms/training/evaluation/experiments/models/deployments）
 * → ML_API_BASE_URL。上游已是统一 R 包络，原样透传不二次包装；
 * 连接失败/超时/未配置 → 503 + R(50300)。</p>
 */
@Slf4j
@Service
public class MlProxyServiceImpl implements MlProxyService {

    /** 普通代理读超时（训练/评估列表等） */
    private static final Duration READ_TIMEOUT = Duration.ofSeconds(120);

    /** 推理调用超时 */
    private static final Duration INFERENCE_TIMEOUT = Duration.ofSeconds(60);

    /** 透传请求头白名单（契约 §6 身份传递） */
    private static final String[] FORWARD_HEADERS = {
            "Authorization", "X-User-Id", "X-Username", "Content-Type", "Accept"};

    private final HttpForwardClient forwardClient;

    private final String mlApiBaseUrl;

    private final String modelServingBaseUrl;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public MlProxyServiceImpl(HttpForwardClient forwardClient,
                              @Value("${ML_API_BASE_URL:http://ml-api:8000}") String mlApiBaseUrl,
                              @Value("${MODEL_SERVING_BASE_URL:http://model-serving:8001}") String modelServingBaseUrl) {
        this.forwardClient = forwardClient;
        this.mlApiBaseUrl = trim(mlApiBaseUrl);
        this.modelServingBaseUrl = trim(modelServingBaseUrl);
    }

    @Override
    public ForwardResponse forward(String method, String subPath, String queryString,
                                   Map<String, String> headers, byte[] body) {
        // 1. 权限校验（等价 @PreAuthorize，编码与 05_seed.sql 一致）
        String authority = MlPermissionResolver.requiredAuthority(subPath, method);
        if (!hasAuthority(authority)) {
            throw new BizException(ErrorCode.FORBIDDEN, "缺少权限: " + authority);
        }
        // 2. 上游路由
        boolean inference = subPath.split("/", 2)[0].equalsIgnoreCase("inference");
        String base = inference ? modelServingBaseUrl : mlApiBaseUrl;
        if (!StringUtils.hasText(base)) {
            return errorResponse(inference
                    ? "model-serving 未配置（MODEL_SERVING_BASE_URL 为空）"
                    : "ml-api 未配置（ML_API_BASE_URL 为空）");
        }
        String url = base + "/api/v1/ml/" + encodePath(subPath)
                + (StringUtils.hasText(queryString) ? "?" + queryString : "");
        // 3. 透传白名单请求头
        Map<String, String> forwarded = new java.util.LinkedHashMap<>();
        for (String name : FORWARD_HEADERS) {
            String value = headers.get(name);
            if (value != null) {
                forwarded.put(name, value);
            }
        }
        try {
            ForwardResponse response = forwardClient.forward(method, url, forwarded, body,
                    inference ? INFERENCE_TIMEOUT : READ_TIMEOUT);
            log.debug("ML 代理 {} {} → {}", method, url, response.status());
            return response;
        } catch (IOException e) {
            log.warn("ML 上游不可达 {} {}: {}", method, url, e.getMessage());
            return errorResponse((inference ? "model-serving" : "ml-api") + " 未连接: " + e.getMessage());
        }
    }

    /** 当前认证主体是否持有权限编码（与 @PreAuthorize hasAuthority 语义一致） */
    private boolean hasAuthority(String authority) {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null) {
            return false;
        }
        return authentication.getAuthorities().stream()
                .anyMatch(granted -> granted.getAuthority().equals(authority));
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
            sb.append(URLEncoder.encode(segments[i], StandardCharsets.UTF_8)
                    .replace("+", "%20"));
        }
        return sb.toString();
    }

    private static String trim(String url) {
        return url == null ? "" : url.replaceAll("/+$", "");
    }
}
