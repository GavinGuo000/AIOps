package com.idap.ai.controller;

import com.idap.ai.dto.ForwardResponse;
import com.idap.ai.service.AiProxyService;
import com.idap.common.constant.CommonConstants;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.util.StreamUtils;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * AI 代理控制器（契约 §9：/api/v1/ai/** 透传 ai-api，含 documents multipart 上传）。
 * 权限按「首段路径+方法」在服务层校验（AiPermissionResolver，编码 ai:*）。
 */
@Slf4j
@Tag(name = "AI 代理")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/ai")
@RequiredArgsConstructor
public class AiProxyController {

    /** 本模块路径前缀（用于提取子路径） */
    private static final String PREFIX = CommonConstants.API_PREFIX + "/ai/";

    private final AiProxyService aiProxyService;

    /** 全方法透传 */
    @Operation(summary = "AI API 代理转发")
    @RequestMapping("/**")
    public void proxy(HttpServletRequest request, HttpServletResponse response) throws IOException {
        String uri = request.getRequestURI();
        String subPath = uri.startsWith(PREFIX) ? uri.substring(PREFIX.length()) : "";
        if (subPath.isEmpty() || subPath.contains("..")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "非法的 AI 代理路径");
        }
        Map<String, String> headers = new LinkedHashMap<>();
        for (String name : new String[]{"Authorization", "X-User-Id", "X-Username", "Content-Type", "Accept"}) {
            String value = request.getHeader(name);
            if (value != null) {
                headers.put(name, value);
            }
        }
        byte[] body = StreamUtils.copyToByteArray(request.getInputStream());
        ForwardResponse forwarded = aiProxyService.forward(
                request.getMethod(), subPath, request.getQueryString(), headers, body);
        response.setStatus(forwarded.status());
        if (forwarded.contentType() != null) {
            response.setContentType(forwarded.contentType());
        }
        response.getOutputStream().write(forwarded.body());
    }
}
