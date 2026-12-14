package com.idap.common.filter;

import com.idap.common.constant.CommonConstants;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;

/**
 * TraceId 过滤器（契约 §5）：
 * 生成 UUID 写入 MDC（日志可输出 %X{traceId}），并写响应头 X-Trace-Id。
 * 若上游已携带合法 X-Trace-Id 则透传，保证跨服务链路一致。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class TraceIdFilter extends OncePerRequestFilter {

    /** 上游 traceId 最大长度，防止日志注入 */
    private static final int MAX_TRACE_ID_LENGTH = 64;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String traceId = resolveTraceId(request);
        MDC.put(CommonConstants.TRACE_ID_MDC_KEY, traceId);
        response.setHeader(CommonConstants.TRACE_ID_HEADER, traceId);
        try {
            filterChain.doFilter(request, response);
        } finally {
            // 请求结束必须清理，避免线程复用导致 traceId 串号
            MDC.remove(CommonConstants.TRACE_ID_MDC_KEY);
        }
    }

    /** 优先复用上游合法 traceId，否则生成 UUID（去掉连字符） */
    private String resolveTraceId(HttpServletRequest request) {
        String incoming = request.getHeader(CommonConstants.TRACE_ID_HEADER);
        if (incoming != null && !incoming.isBlank()
                && incoming.length() <= MAX_TRACE_ID_LENGTH
                && incoming.matches("[A-Za-z0-9\\-]+")) {
            return incoming;
        }
        return UUID.randomUUID().toString().replace("-", "");
    }
}
