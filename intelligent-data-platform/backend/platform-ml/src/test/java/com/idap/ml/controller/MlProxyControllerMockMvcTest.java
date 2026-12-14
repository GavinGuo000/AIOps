package com.idap.ml.controller;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.ml.dto.ForwardResponse;
import com.idap.ml.service.MlProxyService;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ML 代理控制器 MockMvc 测试（standalone）。
 * 重点：上游响应原样写出、50300 降级体、非法路径 40000。
 */
@ExtendWith(MockitoExtension.class)
class MlProxyControllerMockMvcTest {

    @Mock
    private MlProxyService mlProxyService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new MlProxyController(mlProxyService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void shouldPassThroughUpstreamBody() throws Exception {
        String upstream = "{\"code\":200,\"message\":\"success\",\"data\":[]}";
        when(mlProxyService.forward(eq("GET"), eq("datasets"), any(), any(), any()))
                .thenReturn(new ForwardResponse(200, "application/json",
                        upstream.getBytes(StandardCharsets.UTF_8)));
        mockMvc.perform(get("/api/v1/ml/datasets").param("page", "1"))
                .andExpect(status().isOk())
                .andExpect(content().json(upstream));
    }

    @Test
    void shouldReturn503EnvelopeOnDegradation() throws Exception {
        String degraded = "{\"code\":50300,\"message\":\"ml-api 未连接\",\"data\":null}";
        when(mlProxyService.forward(eq("POST"), eq("training"), any(), any(), any()))
                .thenReturn(new ForwardResponse(503, "application/json",
                        degraded.getBytes(StandardCharsets.UTF_8)));
        mockMvc.perform(post("/api/v1/ml/training")
                        .contentType("application/json").content("{}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().json(degraded));
    }

    @Test
    void forbiddenShouldReturn40300() throws Exception {
        when(mlProxyService.forward(any(), any(), any(), any(), any()))
                .thenThrow(new BizException(ErrorCode.FORBIDDEN, "缺少权限: ml:dataset:list"));
        mockMvc.perform(get("/api/v1/ml/datasets"))
                .andExpect(status().isForbidden());
    }

    @Test
    void rootPathShouldReturn40000() throws Exception {
        mockMvc.perform(get("/api/v1/ml/"))
                .andExpect(status().isBadRequest());
    }
}
