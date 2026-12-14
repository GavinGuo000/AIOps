package com.idap.ai.service.impl;

import com.idap.ai.client.HttpForwardClient;
import com.idap.ai.dto.ForwardResponse;
import com.idap.common.exception.BizException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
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
 * AI 代理单元测试（HttpForwardClient mock，不依赖 ai-api 进程）。
 * 重点：透传、documents multipart、权限映射、50300 降级。
 */
@ExtendWith(MockitoExtension.class)
class AiProxyServiceImplTest {

    @Mock
    private HttpForwardClient forwardClient;

    private AiProxyServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new AiProxyServiceImpl(forwardClient, "http://ai-api:8001");
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private void authenticate(String... authorities) {
        List<GrantedAuthority> granted =
                Arrays.stream(authorities).map(SimpleGrantedAuthority::new).toList();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("tester", null, granted));
    }

    private Map<String, String> authHeaders() {
        return Map.of("Authorization", "Bearer jwt", "X-User-Id", "1", "X-Username", "analyst");
    }

    @Test
    void forwardShouldPassThroughEnvelope() throws IOException {
        authenticate("ai:rag:query");
        byte[] upstream = "{\"code\":200,\"message\":\"success\",\"data\":{\"answer\":\"x\"}}"
                .getBytes(StandardCharsets.UTF_8);
        when(forwardClient.forward(eq("POST"), anyString(), any(), any(), any(Duration.class)))
                .thenReturn(new ForwardResponse(200, "application/json", upstream));

        ForwardResponse response = service.forward("POST", "rag/query", null, authHeaders(),
                "{\"question\":\"q\"}".getBytes(StandardCharsets.UTF_8));

        assertEquals(200, response.status());
        assertEquals(new String(upstream, StandardCharsets.UTF_8),
                new String(response.body(), StandardCharsets.UTF_8));
        ArgumentCaptor<String> url = ArgumentCaptor.forClass(String.class);
        verify(forwardClient).forward(eq("POST"), url.capture(), any(), any(), any());
        assertEquals("http://ai-api:8001/api/v1/ai/rag/query", url.getValue());
    }

    @Test
    void documentsUploadShouldForwardMultipart() throws IOException {
        authenticate("ai:document:upload");
        byte[] multipart = "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.pdf\"\r\n\r\nPDF\r\n--b--"
                .getBytes(StandardCharsets.UTF_8);
        when(forwardClient.forward(eq("POST"), anyString(), any(), any(), any(Duration.class)))
                .thenReturn(new ForwardResponse(200, "application/json", "{}".getBytes(StandardCharsets.UTF_8)));
        service.forward("POST", "documents/upload", "kb_id=1",
                Map.of("Authorization", "Bearer jwt",
                        "Content-Type", "multipart/form-data; boundary=b"), multipart);
        ArgumentCaptor<byte[]> body = ArgumentCaptor.forClass(byte[].class);
        ArgumentCaptor<String> url = ArgumentCaptor.forClass(String.class);
        verify(forwardClient).forward(eq("POST"), url.capture(), any(), body.capture(), any());
        assertEquals("http://ai-api:8001/api/v1/ai/documents/upload?kb_id=1", url.getValue());
        assertEquals(multipart.length, body.getValue().length);
    }

    @Test
    void modelTestShouldRequireTestPermission() {
        authenticate("ai:model:list");
        BizException e = assertThrows(BizException.class,
                () -> service.forward("POST", "models/1/test", null, authHeaders(), new byte[0]));
        assertEquals(40300, e.getCode());
    }

    @Test
    void modelTestWithPermissionShouldForward() throws IOException {
        authenticate("ai:model:test");
        when(forwardClient.forward(eq("POST"), anyString(), any(), any(), any(Duration.class)))
                .thenReturn(new ForwardResponse(200, "application/json", "{}".getBytes(StandardCharsets.UTF_8)));
        service.forward("POST", "models/1/test", null, authHeaders(), new byte[0]);
        verify(forwardClient).forward(eq("POST"),
                eq("http://ai-api:8001/api/v1/ai/models/1/test"), any(), any(), any());
    }

    @Test
    void upstreamUnreachableShouldReturn503R() throws IOException {
        authenticate("ai:chat:list");
        when(forwardClient.forward(anyString(), anyString(), any(), any(), any(Duration.class)))
                .thenThrow(new IOException("Connection refused"));
        ForwardResponse response = service.forward("GET", "chat/sessions", null, authHeaders(), new byte[0]);
        assertEquals(503, response.status());
        assertTrue(new String(response.body(), StandardCharsets.UTF_8).contains("\"code\":50300"));
    }

    @Test
    void unknownSegmentShouldBeRejected() {
        authenticate("ai:model:list");
        BizException e = assertThrows(BizException.class,
                () -> service.forward("GET", "secrets", null, authHeaders(), new byte[0]));
        assertEquals(40300, e.getCode());
    }

    @Test
    void unconfiguredShouldReturn50300() {
        authenticate("ai:askdata:query");
        AiProxyServiceImpl blank = new AiProxyServiceImpl(forwardClient, "");
        ForwardResponse response = blank.forward("POST", "ask-data/query", null, authHeaders(), new byte[0]);
        assertEquals(503, response.status());
        assertTrue(new String(response.body(), StandardCharsets.UTF_8).contains("未配置"));
    }
}
