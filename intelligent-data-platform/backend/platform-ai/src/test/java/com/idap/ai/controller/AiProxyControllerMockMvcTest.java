package com.idap.ai.controller;

import com.idap.ai.dto.ForwardResponse;
import com.idap.ai.service.AiProxyService;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * AI 代理控制器 MockMvc 测试（standalone）。
 */
@ExtendWith(MockitoExtension.class)
class AiProxyControllerMockMvcTest {

    @Mock
    private AiProxyService aiProxyService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new AiProxyController(aiProxyService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void shouldPassThroughUpstreamBody() throws Exception {
        String upstream = "{\"code\":200,\"message\":\"success\",\"data\":{\"logs\":[]}}";
        when(aiProxyService.forward(eq("GET"), eq("logs"), any(), any(), any()))
                .thenReturn(new ForwardResponse(200, "application/json",
                        upstream.getBytes(StandardCharsets.UTF_8)));
        mockMvc.perform(get("/api/v1/ai/logs").param("page", "1"))
                .andExpect(status().isOk())
                .andExpect(content().json(upstream));
    }

    @Test
    void multipartUploadShouldForwardRawBody() throws Exception {
        String upstream = "{\"code\":200,\"message\":\"success\",\"data\":{\"id\":5}}";
        when(aiProxyService.forward(eq("POST"), eq("documents/upload"), any(), any(), any()))
                .thenReturn(new ForwardResponse(200, "application/json",
                        upstream.getBytes(StandardCharsets.UTF_8)));
        mockMvc.perform(multipart("/api/v1/ai/documents/upload")
                        .file(new org.springframework.mock.web.MockMultipartFile(
                                "file", "spec.pdf", "application/pdf", "PDF".getBytes(StandardCharsets.UTF_8)))
                        .param("kb_id", "1"))
                .andExpect(status().isOk())
                .andExpect(content().json(upstream));
    }

    @Test
    void shouldReturn503EnvelopeOnDegradation() throws Exception {
        String degraded = "{\"code\":50300,\"message\":\"ai-api 未连接\",\"data\":null}";
        when(aiProxyService.forward(any(), any(), any(), any(), any()))
                .thenReturn(new ForwardResponse(503, "application/json",
                        degraded.getBytes(StandardCharsets.UTF_8)));
        mockMvc.perform(get("/api/v1/ai/models"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().json(degraded));
    }

    @Test
    void forbiddenShouldReturn40300() throws Exception {
        when(aiProxyService.forward(any(), any(), any(), any(), any()))
                .thenThrow(new BizException(ErrorCode.FORBIDDEN, "缺少权限: ai:rag:query"));
        mockMvc.perform(get("/api/v1/ai/rag/config"))
                .andExpect(status().isForbidden());
    }
}
