package com.idap.ml.service.impl;

import com.idap.common.exception.BizException;
import com.idap.ml.client.HttpForwardClient;
import com.idap.ml.dto.ForwardResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ML 代理单元测试（HttpForwardClient mock，不依赖 ml-api 进程）。
 * 重点：透传（body/状态/头）、inference 路由、权限映射、50300 降级。
 */
@ExtendWith(MockitoExtension.class)
class MlProxyServiceImplTest {

    @Mock
    private HttpForwardClient forwardClient;

    private MlProxyServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new MlProxyServiceImpl(forwardClient, "http://ml-api:8002", "http://model-serving:8003");
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private void authenticate(String... authorities) {
        List<org.springframework.security.core.GrantedAuthority> granted =
                java.util.Arrays.stream(authorities).map(SimpleGrantedAuthority::new).toList();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("tester", null, granted));
    }

    private Map<String, String> authHeaders() {
        return Map.of("Authorization", "Bearer jwt-token", "X-User-Id", "1",
                "X-Username", "admin", "Content-Type", "application/json");
    }

    @Test
    void forwardShouldPassThroughUpstreamEnvelope() throws IOException {
        authenticate("ml:dataset:list");
        byte[] upstream = "{\"code\":200,\"message\":\"success\",\"data\":{\"page\":1}}"
                .getBytes(StandardCharsets.UTF_8);
        when(forwardClient.forward(eq("GET"), anyString(), any(), any(), any(Duration.class)))
                .thenReturn(new ForwardResponse(200, "application/json", upstream));

        ForwardResponse response = service.forward("GET", "datasets", "page=1&size=10", authHeaders(), new byte[0]);

        // 原样透传，不二次包装
        assertEquals(200, response.status());
        assertEquals(new String(upstream, StandardCharsets.UTF_8),
                new String(response.body(), StandardCharsets.UTF_8));
        ArgumentCaptor<Map<String, String>> headers = ArgumentCaptor.forClass(Map.class);
        ArgumentCaptor<String> url = ArgumentCaptor.forClass(String.class);
        verify(forwardClient).forward(eq("GET"), url.capture(), headers.capture(), any(), any());
        assertEquals("http://ml-api:8002/api/v1/ml/datasets?page=1&size=10", url.getValue());
        assertEquals("Bearer jwt-token", headers.getValue().get("Authorization"));
        assertEquals("admin", headers.getValue().get("X-Username"));
    }

    @Test
    void inferenceShouldRouteToModelServing() throws IOException {
        authenticate("ml:inference:predict");
        when(forwardClient.forward(eq("POST"), anyString(), any(), any(), any(Duration.class)))
                .thenReturn(new ForwardResponse(200, "application/json", "{}".getBytes(StandardCharsets.UTF_8)));
        service.forward("POST", "inference/predict", null, authHeaders(), "{\"features\":{}}".getBytes());
        verify(forwardClient).forward(eq("POST"),
                eq("http://model-serving:8003/api/v1/ml/inference/predict"), any(), any(), any());
    }

    @Test
    void multipartUploadShouldForwardRawBodyWithContentType() throws IOException {
        authenticate("ml:dataset:create");
        byte[] multipart = "--boundary\r\nContent-Disposition: form-data; name=\"file\"\r\n\r\nx\r\n--boundary--"
                .getBytes(StandardCharsets.UTF_8);
        when(forwardClient.forward(eq("POST"), anyString(), any(), any(), any(Duration.class)))
                .thenReturn(new ForwardResponse(200, "application/json", "{}".getBytes(StandardCharsets.UTF_8)));
        Map<String, String> headers = Map.of(
                "Authorization", "Bearer jwt",
                "Content-Type", "multipart/form-data; boundary=boundary");
        service.forward("POST", "datasets/upload", null, headers, multipart);
        ArgumentCaptor<byte[]> body = ArgumentCaptor.forClass(byte[].class);
        ArgumentCaptor<Map<String, String>> sent = ArgumentCaptor.forClass(Map.class);
        verify(forwardClient).forward(eq("POST"), anyString(), sent.capture(), body.capture(), any());
        // 原始 multipart 字节 + 原 Content-Type（含 boundary）透传
        assertEquals(multipart.length, body.getValue().length);
        assertEquals("multipart/form-data; boundary=boundary", sent.getValue().get("Content-Type"));
    }

    @Test
    void upstreamUnreachableShouldReturn503R() throws IOException {
        authenticate("ml:dataset:list");
        when(forwardClient.forward(anyString(), anyString(), any(), any(), any(Duration.class)))
                .thenThrow(new IOException("Connection refused"));
        ForwardResponse response = service.forward("GET", "datasets", null, authHeaders(), new byte[0]);
        assertEquals(503, response.status());
        String json = new String(response.body(), StandardCharsets.UTF_8);
        assertTrue(json.contains("\"code\":50300"));
        assertTrue(json.contains("未连接"));
    }

    @Test
    void missingPermissionShouldReturn40300() {
        authenticate("ml:training:list");
        BizException e = assertThrows(BizException.class,
                () -> service.forward("DELETE", "datasets/1", null, authHeaders(), new byte[0]));
        assertEquals(40300, e.getCode());
    }

    @Test
    void unknownSegmentShouldBeRejected() {
        authenticate("ml:dataset:list");
        BizException e = assertThrows(BizException.class,
                () -> service.forward("GET", "admin/shutdown", null, authHeaders(), new byte[0]));
        assertEquals(40300, e.getCode());
    }

    @Test
    void unconfiguredUpstreamShouldReturn50300() {
        authenticate("ml:dataset:list");
        MlProxyServiceImpl blank = new MlProxyServiceImpl(forwardClient, "", "");
        ForwardResponse response = blank.forward("GET", "datasets", null, authHeaders(), new byte[0]);
        assertEquals(503, response.status());
        assertTrue(new String(response.body(), StandardCharsets.UTF_8).contains("未配置"));
    }
}
